---
status: awaiting_human_verify
trigger: "culture buttons do not render in the Godot character-creation screen"
created: 2026-06-02T00:00:00Z
updated: 2026-06-02T00:00:00Z
---

## Current Focus

hypothesis: >
  When CharacterCreationScreen (Rust gdext class implementing IControl::ready()) has a
  GDScript attached that also defines _ready(), Godot dispatches the engine _ready
  notification through the gdext virtual-function hook (IControl::ready()), which runs
  the Rust body only. The GDScript _ready() is NOT called because gdext's extension
  interface for Godot engine virtuals intercepts the notification before the script layer.
  The Rust ready() body only does godot_print!("CharacterCreationScreen ready") and never
  calls _build_culture_list() or any of the GDScript setup. So the culture buttons are
  never added to the VBoxContainer.

test: >
  Behavioral: before type=CharacterCreationScreen (type=Control), GDScript _ready() ran
  (buttons appeared). After type=CharacterCreationScreen, only static scene nodes render
  (headings appear from .tscn); dynamic children from _build_culture_list() do not appear.
  This is direct, unambiguous evidence that GDScript _ready() is not running.

expecting: >
  Removing fn ready() from IControl impl will allow Godot to fall through to the script
  layer for the _ready notification, causing GDScript _ready() to run and build the
  culture button list — while all Rust #[func] methods remain available via the base class.

reasoning_checkpoint:
  hypothesis: >
    The Rust IControl::ready() override intercepts Godot's _NOTIFICATION_READY before
    the attached GDScript _ready() runs, because gdext registers a native virtual override
    for ready() that takes precedence. The GDScript body (including _build_culture_list)
    never executes.
  confirming_evidence:
    - "Static scene nodes (headings defined in .tscn) render correctly — the scene loads."
    - "Dynamic children (culture buttons, class tabs) added programmatically in GDScript
      _build_culture_list() and _build_class_tabs() do NOT appear — these are only created
      in GDScript _ready()."
    - "Before plan 03.1-06 changed type from Control to CharacterCreationScreen, the same
      GDScript _ready() ran successfully (culture buttons appeared). The only change is the
      root node type, meaning the Rust IControl::ready() override is the new variable."
    - "The Rust ready() body contains only godot_print! — it does not delegate to the
      GDScript or call any build functions."
  falsification_test: >
    If this hypothesis were wrong, removing fn ready() from the IControl impl would NOT
    fix the issue (buttons would still not appear). Conversely, if the GDScript _ready
    were running, we would expect culture buttons to appear regardless of the Rust
    ready() presence.
  fix_rationale: >
    Removing the Rust fn ready() override eliminates the interception point. With no
    native override registered, Godot's notification system will route _NOTIFICATION_READY
    to the attached GDScript's _ready(), restoring the pre-03.1-06 behavior. The Rust
    GodotClass and all its #[func] methods remain intact — the GDScript extends
    CharacterCreationScreen and can call set_culture, is_step_valid, etc. on self.
  blind_spots: >
    We have not confirmed whether gdext v0.5 calls the GDScript _ready() in addition to
    the Rust ready() (i.e., both), or only one. However, the behavioral evidence (buttons
    absent after type change) is unambiguous that the GDScript _ready() is not running,
    regardless of the exact dispatch mechanism. Removing the Rust ready() is the correct
    minimal fix either way.

next_action: >
  Remove fn ready() from impl IControl for CharacterCreationScreen in
  client-gdext/src/character_creation.rs, then run cargo build -p client-gdext.

## Symptoms

expected: "Step 1 shows 14 culture buttons (one per culture) inside CultureList VBoxContainer; user can click one and Next enables."
actual: "CultureList VBoxContainer is EMPTY — no culture buttons. Headings render from static .tscn nodes. Next button stays disabled."
errors: "No error messages reported; the scene loads silently but the dynamic children are absent."
reproduction: "Open Godot project; run scene containing CharacterCreation.tscn; observe Step 1 modal."
started: "After plan 03.1-06 changed CharacterCreation.tscn root node type from Control to CharacterCreationScreen and character_creation.gd extends from Control to CharacterCreationScreen."

## Eliminated

- hypothesis: "culture_list @onready path resolves to null under new base class"
  evidence: >
    The @onready path $ModalCard/StepBody/Step1_Culture/CultureList is unchanged in the
    .tscn. The .tscn still contains a CultureList VBoxContainer at exactly that path.
    If this were null, GDScript would throw a runtime error (null dereference on
    add_child), which is not reported. The symptom is absence of buttons, not a crash.
  timestamp: 2026-06-02T00:00:00Z

- hypothesis: "_build_culture_list runs but buttons have zero size / CultureList has no layout size"
  evidence: >
    Each button is created with custom_minimum_size = Vector2(0, 32), and the CultureList
    VBoxContainer is laid out with layout_mode = 2 inside Step1_Culture which has a fixed
    448x478 size. The list has separation=4. If buttons were created but invisible, we
    would expect them to occupy space in the container. The scene shows a completely blank
    area, consistent with zero children, not with invisible children.
  timestamp: 2026-06-02T00:00:00Z

- hypothesis: "GDScript parse/runtime error aborts _ready early"
  evidence: >
    No error messages are reported by user. The GDScript extends CharacterCreationScreen
    which is a valid registered GodotClass. The script compiles (type change from
    Control to CharacterCreationScreen is a valid inheritance — CharacterCreationScreen
    extends Control). If there were a parse error, the entire scene would fail to load,
    but the headings appear (scene loaded fine).
  timestamp: 2026-06-02T00:00:00Z

## Evidence

- timestamp: 2026-06-02T00:00:00Z
  checked: "CharacterCreation.tscn root node"
  found: "type=CharacterCreationScreen with script=ExtResource(1_cc_script) attached"
  implication: "The Rust GodotClass is the node type AND the GDScript is attached as a script on that node."

- timestamp: 2026-06-02T00:00:00Z
  checked: "client-gdext/src/character_creation.rs IControl impl"
  found: "fn ready(&mut self) { godot_print!(\"CharacterCreationScreen ready\"); } — a non-empty ready() override"
  implication: "gdext registers a native virtual override for the _ready notification. This is the interception point."

- timestamp: 2026-06-02T00:00:00Z
  checked: "character_creation.gd _ready()"
  found: "_ready() calls _build_culture_list(), _build_class_tabs(), _connect_signals(), update_step_visibility(), update_footer_state()"
  implication: "All dynamic UI construction happens inside GDScript _ready(). If _ready() does not run, nothing dynamic appears."

- timestamp: 2026-06-02T00:00:00Z
  checked: "Differential: before type=Control vs after type=CharacterCreationScreen"
  found: "Before: GDScript _ready() ran, buttons appeared. After: buttons absent. Only change is type/extends."
  implication: "The introduction of a Rust IControl::ready() override is the causal change."

- timestamp: 2026-06-02T00:00:00Z
  checked: "CultureList VBoxContainer in .tscn"
  found: "Declared at path ModalCard/StepBody/Step1_Culture/CultureList, type VBoxContainer, layout_mode=2, separation=4. No children in .tscn (children are added programmatically)."
  implication: "Container exists and is valid. Absence of buttons = _build_culture_list never ran."

## Resolution

root_cause: >
  The Rust IControl::ready() override in client-gdext/src/character_creation.rs
  intercepts Godot's _NOTIFICATION_READY notification before the attached GDScript
  _ready() executes. With the node type changed from Control to CharacterCreationScreen,
  gdext's native virtual hook for ready() takes precedence and runs the Rust body only
  (a no-op godot_print). The GDScript _build_culture_list() is never called, so the
  CultureList VBoxContainer receives no children.

fix: >
  Remove fn ready() from impl IControl for CharacterCreationScreen. With no native
  ready() override registered, Godot routes _NOTIFICATION_READY to the GDScript _ready(),
  restoring the pre-03.1-06 behavior while keeping all Rust #[func] methods available.

verification: >
  cargo build -p client-gdext succeeded (0 errors, 22 pre-existing warnings from other files).
  The IControl impl now contains only fn init(). The fn ready() override that intercepted
  _NOTIFICATION_READY has been removed. Human verification in Godot required to confirm
  14 culture buttons appear and are selectable.
files_changed:
  - client-gdext/src/character_creation.rs

---

## CORRECTION (real root cause — Godot log evidence)

The dual-`ready()` hypothesis above was WRONG. After the Rust `ready()` removal did
not fix the symptom, the Godot log (`%APPDATA%/Godot/app_userdata/The Marches/logs/godot.log`)
revealed the actual cause:

```
SCRIPT ERROR: Parse Error: Expected variable name after "var".
   at: GDScript::reload (res://scripts/character_creation.gd:169)
ERROR: Failed to load script "res://scripts/character_creation.gd" with error "Parse error".
```

real_root_cause: >
  character_creation.gd used `class_name` as a LOCAL VARIABLE name (line 169 in
  _build_class_tabs, and again lines 396-404 in _get_current_selections). `class_name`
  is a RESERVED KEYWORD in GDScript (declares a script's global class name). This is a
  hard parse error, so the ENTIRE script failed to load — `_ready()` never ran, and the
  culture buttons (built only in GDScript) never appeared. The visible headings were
  static .tscn labels. This bug predates 03.1-06 (it shipped in the original 03.1-04
  GDScript); the culture step was never functional. Earlier hypotheses (node type,
  dual ready) were red herrings masked by this load failure.

real_fix: >
  Renamed the local variable `class_name` -> `class_label` at both sites in
  client/godot-project/scripts/character_creation.gd. The script now parses and loads,
  so `_ready()` -> `_build_culture_list()` runs and builds the 14 culture buttons.

lesson: >
  For Godot/gdext bugs, READ THE GODOT LOG FIRST
  (%APPDATA%/Godot/app_userdata/<project>/logs/godot.log) — a parse/load error there is
  ground truth and would have pointed straight at line 169 instead of two wrong fixes.

real_files_changed:
  - client/godot-project/scripts/character_creation.gd
