//! CharacterCreationScreen GodotClass — client-side character creation state machine.
//!
//! # Architecture
//!
//! This `Control`-derived GodotClass holds the creation state (selected culture, class,
//! name, current step) and exposes `#[func]` methods called by the GDScript wiring layer
//! (`character_creation.gd`). All network actions are dispatched through the existing
//! `NetClient` node via `try_get_node_as`.
//!
//! # 5-Step Creation Flow
//!
//! 1. Culture / Lineage  (set_culture → triggers NameSuggestion request)
//! 2. Name               (set_name → stored for confirm_creation)
//! 3. Origin Class       (set_class → stored for confirm_creation)
//! 4. Congenital Traits  (read-only; populated by server response)
//! 5. Confirm            (confirm_creation → sends CharacterCreationRequest)
//!
//! # Security (T-03.1-12, T-03.1-13, T-03.1-14)
//!
//! Client-side validation (name check, step guards) is UX-only.
//! The server is authoritative on all validation. All inputs are re-validated in
//! `CharacterCreationHandler` (plan 03.1-03) before any entity is spawned.
//!
//! # Node path resolution
//!
//! The scene tree for character creation (from UI-SPEC.md §Scene & Node Structure):
//!   Main/MacroView/NetClient    — NetClient is a child of MacroView
//!   Main/CharacterCreationLayer/CharacterCreationScreen  — this node
//!
//! From this node, the relative path to NetClient is `../../MacroView/NetClient`.
//! From MacroView, the relative path to CharacterCreationScreen is
//! `../CharacterCreationLayer/CharacterCreationScreen`.

use godot::classes::{Control, IControl};
use godot::global::godot_print;
use godot::prelude::*;
use shared_types::character_creation::{CharacterCreationRequest, NameSuggestionRequest};
use shared_types::wire_protocol::{ActionFrame, ClientAction};

use crate::net_client::NetClient;

/// Character creation screen — a `Control`-derived GodotClass that owns all
/// creation state and exposes a `#[func]` API callable from GDScript.
///
/// Registered with gdext so that `CharacterCreationScreen` appears in Godot's
/// "Add Node" dialog after a successful `cargo build -p client-gdext`.
#[derive(GodotClass)]
#[class(base=Control)]
pub struct CharacterCreationScreen {
    base: Base<Control>,
    /// Culture chosen in Step 1 (0..13; None = not yet selected).
    selected_culture_id: Option<u8>,
    /// Class chosen in Step 3 (0..24; None = not yet selected).
    selected_class_id: Option<u8>,
    /// Name typed or selected in Step 2.
    chosen_name: GString,
    /// Current active step (1..=5).
    current_step: u8,
    /// Name suggestions from the server's NameSuggestions DeltaEvent.
    suggested_names: Vec<GString>,
    /// True while waiting for server's CharacterCreated / CharacterCreationFailed response.
    creation_pending: bool,
}

#[godot_api]
impl IControl for CharacterCreationScreen {
    fn init(base: Base<Control>) -> Self {
        Self {
            base,
            selected_culture_id: None,
            selected_class_id: None,
            chosen_name: GString::new(),
            current_step: 1,
            suggested_names: Vec::new(),
            creation_pending: false,
        }
    }

    fn ready(&mut self) {
        godot_print!("CharacterCreationScreen ready");
    }
}

#[godot_api]
impl CharacterCreationScreen {
    // -----------------------------------------------------------------------
    // Step setters (called from GDScript buttons / signals)
    // -----------------------------------------------------------------------

    /// Set the chosen culture and immediately request name suggestions from the server.
    ///
    /// Called by GDScript when a culture button in Step 1 is pressed.
    ///
    /// `culture_id` is passed from GDScript as `i32`; clamped to u8 range (0..13).
    #[func]
    pub fn set_culture(&mut self, culture_id: i32) {
        self.selected_culture_id = Some(culture_id as u8);
        godot_print!("CharacterCreationScreen: culture selected = {}", culture_id);
        // Dispatch a RequestNameSuggestions action via NetClient.
        // Node path: from CharacterCreationScreen at Main/CharacterCreationLayer/CharacterCreationScreen,
        // NetClient is at Main/MacroView/NetClient — relative path: ../../MacroView/NetClient
        let req = NameSuggestionRequest {
            culture_id: culture_id as u8,
            count: 5,
        };
        let frame = ActionFrame {
            tick: 0,
            action: ClientAction::RequestNameSuggestions(req),
        };
        self.send_action_frame(frame);
    }

    /// Store the chosen name (called from GDScript LineEdit / suggestion button).
    #[func]
    pub fn set_name(&mut self, name: GString) {
        self.chosen_name = name;
    }

    /// Set the chosen origin class.
    ///
    /// `class_id` is passed from GDScript as `i32`; stored as u8 (0..24).
    #[func]
    pub fn set_class(&mut self, class_id: i32) {
        self.selected_class_id = Some(class_id as u8);
        godot_print!("CharacterCreationScreen: class selected = {}", class_id);
    }

    // -----------------------------------------------------------------------
    // Step navigation
    // -----------------------------------------------------------------------

    /// Advance to the next step if the current step has a valid selection.
    ///
    /// Returns the new `current_step` (unchanged if validation fails or already at 5).
    #[func]
    pub fn advance_step(&mut self) -> i32 {
        if self.current_step < 5 && self.is_step_valid() {
            self.current_step += 1;
            godot_print!("CharacterCreationScreen: advanced to step {}", self.current_step);
        }
        self.current_step as i32
    }

    /// Go back one step.
    ///
    /// Returns the new `current_step` (unchanged if already at step 1).
    #[func]
    pub fn go_back(&mut self) -> i32 {
        if self.current_step > 1 {
            self.current_step -= 1;
            godot_print!("CharacterCreationScreen: went back to step {}", self.current_step);
        }
        self.current_step as i32
    }

    /// Return the current active step (1..=5).
    #[func]
    pub fn get_current_step(&self) -> i32 {
        self.current_step as i32
    }

    /// Return whether the current step has a valid selection (used to gate Next button).
    ///
    /// Step 1: culture selected; Step 2: non-empty name; Step 3: class selected;
    /// Steps 4–5: always valid (read-only / confirm).
    #[func]
    pub fn is_step_valid(&self) -> bool {
        match self.current_step {
            1 => self.selected_culture_id.is_some(),
            2 => !self.chosen_name.is_empty(),
            3 => self.selected_class_id.is_some(),
            4 | 5 => true,
            _ => false,
        }
    }

    // -----------------------------------------------------------------------
    // Name suggestions
    // -----------------------------------------------------------------------

    /// Return the current name suggestions as a Godot `PackedStringArray`.
    ///
    /// Returns an empty array if no suggestions have arrived yet.
    #[func]
    pub fn get_suggested_names(&self) -> PackedStringArray {
        let mut arr = PackedStringArray::new();
        // Collect into owned Vec<GString> and use extend (which takes IntoIterator<Item=GString>).
        arr.extend(self.suggested_names.iter().cloned());
        arr
    }

    /// Called by GDScript when a `NameSuggestions` DeltaEvent is processed in MacroView.
    ///
    /// Replaces the suggestion list; GDScript will poll `get_suggested_names()` after
    /// calling this to refresh the suggestion buttons.
    #[func]
    pub fn on_name_suggestions(&mut self, names: PackedStringArray) {
        self.suggested_names = names.as_slice().to_vec();
        godot_print!(
            "CharacterCreationScreen: received {} name suggestions",
            self.suggested_names.len()
        );
    }

    // -----------------------------------------------------------------------
    // Creation submission
    // -----------------------------------------------------------------------

    /// Submit the character creation request to the server.
    ///
    /// Preconditions: not already pending, culture + class selected, name non-empty.
    /// On success: sets `creation_pending = true`, sends `ClientAction::CharacterCreate`.
    /// GDScript polls `is_creation_pending()` to show the "Creating..." disabled state.
    #[func]
    pub fn confirm_creation(&mut self) {
        if self.creation_pending {
            godot_print!("CharacterCreationScreen: confirm_creation called while already pending — ignored");
            return;
        }
        let (Some(culture_id), Some(class_id)) =
            (self.selected_culture_id, self.selected_class_id)
        else {
            godot_print!("CharacterCreationScreen: confirm_creation called before culture/class selected");
            return;
        };
        if self.chosen_name.is_empty() {
            godot_print!("CharacterCreationScreen: confirm_creation called with empty name");
            return;
        }

        // Non-deterministic entropy for client_seed; the server XORs with SERVER_SALT.
        // Using SystemTime is acceptable here — client_seed is a randomness contribution,
        // not a deterministic sim value. f32/f64 are not involved.
        let client_seed: u64 = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|d| d.as_nanos() as u64)
            .unwrap_or(42u64);

        self.creation_pending = true;

        let req = CharacterCreationRequest {
            culture_id,
            origin_class_id: class_id,
            chosen_name: self.chosen_name.to_string(),
            client_seed,
        };
        godot_print!(
            "CharacterCreation: request sent for culture={} class={}",
            culture_id,
            class_id
        );
        let frame = ActionFrame {
            tick: 0,
            action: ClientAction::CharacterCreate(req),
        };
        self.send_action_frame(frame);
    }

    /// Return whether a creation request is in-flight (waiting for server response).
    #[func]
    pub fn is_creation_pending(&self) -> bool {
        self.creation_pending
    }

    // -----------------------------------------------------------------------
    // Callbacks invoked by GDScript when DeltaEvents arrive via MacroView
    // -----------------------------------------------------------------------

    /// Called by GDScript (or MacroView) when `CharacterCreated` DeltaEvent is processed.
    ///
    /// Clears `creation_pending` and hides this Control node so the macro map is
    /// revealed beneath the (now-dismissed) CanvasLayer.
    #[func]
    pub fn on_creation_success(&mut self) {
        self.creation_pending = false;
        // Hide this Control so the CharacterCreationLayer shows nothing.
        // GDScript may also hide the parent CanvasLayer; both are idempotent.
        self.base_mut().set_visible(false);
        godot_print!("CharacterCreationScreen: creation succeeded — screen hidden");
    }

    /// Called by GDScript (or MacroView) when `CharacterCreationFailed` DeltaEvent is processed.
    ///
    /// Clears `creation_pending` so the player can correct and resubmit.
    #[func]
    pub fn on_creation_failed(&mut self, reason: GString) {
        self.creation_pending = false;
        godot_print!("CharacterCreationScreen: creation failed — {}", reason);
    }

    /// Reset all creation state back to Step 1 (called by "Start Over" button).
    #[func]
    pub fn reset(&mut self) {
        self.selected_culture_id = None;
        self.selected_class_id = None;
        self.chosen_name = GString::new();
        self.current_step = 1;
        self.suggested_names.clear();
        self.creation_pending = false;
        godot_print!("CharacterCreationScreen: state reset to step 1");
    }

    // -----------------------------------------------------------------------
    // Internal helpers
    // -----------------------------------------------------------------------

    /// Send an ActionFrame via the NetClient node.
    ///
    /// Resolves NetClient at path `../../MacroView/NetClient` (relative to this node,
    /// which sits at Main/CharacterCreationLayer/CharacterCreationScreen).
    fn send_action_frame(&self, frame: ActionFrame) {
        let maybe_client: Option<Gd<NetClient>> = self
            .base()
            .try_get_node_as::<NetClient>("../../MacroView/NetClient");

        if let Some(client_gd) = maybe_client {
            let client = client_gd.bind();
            if let Some(tx) = &client.action_tx {
                if let Err(e) = tx.try_send(frame) {
                    godot_print!(
                        "CharacterCreationScreen: action_tx full — dropped frame: {}",
                        e
                    );
                }
            } else {
                godot_print!("CharacterCreationScreen: NetClient not connected — action dropped");
            }
        } else {
            godot_print!(
                "CharacterCreationScreen: NetClient not found at ../../MacroView/NetClient"
            );
        }
    }
}
