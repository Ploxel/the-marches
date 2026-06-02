## CharacterCreationScreen GDScript — wires UI signals to the Rust CharacterCreationScreen node.
##
## All game logic lives in client-gdext/src/character_creation.rs (CharacterCreationScreen).
## This script handles:
##   - Node path resolution and @onready wiring
##   - Button signal connections for each step
##   - Name LineEdit validation and auto-capitalization
##   - Step visibility switching
##   - NextButton / BackButton state management
##   - "Regenerate names" debounce (T-03.1-13 DoS mitigation)
##   - Populating class tabs from static data
##
## Extends CharacterCreationScreen (matches CharacterCreationScreen base class in the .tscn)

extends CharacterCreationScreen

# -------------------------------------------------------------------------
# Culture names (indices 0..13, matching Azgaar cultures in Eryndor world)
# -------------------------------------------------------------------------
const CULTURE_NAMES: Array = [
    "Wildlands",    # 0
    "Durinn",       # 1
    "Elvish",       # 2
    "Enlandic",     # 3
    "Trow",         # 4
    "Schwarzen",    # 5
    "Kobblin",      # 6
    "Drake",        # 7
    "Rakhnid",      # 8
    "Angshire",     # 9
    "Astellian",    # 10
    "Orcish",       # 11
    "Imperial",     # 12
    "Rabian",       # 13
]

# Class data: [id, name, estrato_tab (0-4), stat_label, skills_label, equipment_label]
# Estrato: 0=Rural, 1=Urbano, 2=Enlistado, 3=Instruido, 4=Marginal
const CLASS_DATA: Array = [
    [0, "Cazador Furtivo", 0, "DEX +2, WIS +1", "Archery, Trapping, Foraging", "Hunting bow, knife"],
    [1, "Lenador", 0, "STR +2, CON +1", "Axe, Carpentry, Strength", "Felling axe, boots"],
    [2, "Minero", 0, "CON +2, STR +1", "Knapping, Strength, Maintenance", "Pickaxe, lantern"],
    [3, "Pastor de Cabras", 0, "WIS +2, CHA +1", "Spear, Animal Care, Foraging", "Wooden spear, hide coat"],
    [4, "Colono de Frontera", 0, "CON +2, STR +1", "Masonry, Carpentry, Foraging", "Farm tools, seed sack"],
    [5, "Aprendiz de Herrero", 1, "STR +2, CON +1", "Blacksmithing, Short Blunt, Welding", "Forge hammer, tongs"],
    [6, "Sastre de Gremio", 1, "DEX +2, CHA +1", "Tailoring, Lightfooted, Nimble", "Sewing tools, cloth"],
    [7, "Picapedrero", 1, "CON +2, STR +1", "Masonry, Long Blunt, Knapping", "Mason tools, chisel"],
    [8, "Carpintero", 1, "CON +2, DEX +1", "Carpentry, Strength, Maintenance", "Carpentry tools, planks"],
    [9, "Escribiente de Almacen", 1, "INT +2, CHA +1", "Lore, Cooking, Nimble", "Writing tools, ledger"],
    [10, "Escudero de Campana", 2, "STR +2, CON +1", "Long Blade, Animal Care, Fitness", "Short sword, gambeson"],
    [11, "Guardia de Puerta", 2, "CON +2, DEX +1", "Spear, First Aid, Short Blunt", "Military spear, iron helm"],
    [12, "Ballestero Mercenario", 2, "DEX +2, CON +1", "Aiming, Reloading, Lightfooted", "Light crossbow, bolts"],
    [13, "Buscavidas del Foso", 2, "STR +2, CON +1", "Strength, Fitness, Short Blunt", "Leather pauldron, wraps"],
    [14, "Explorador de Vanguardia", 2, "WIS +2, DEX +1", "Tracking, Animal Care, Sneaking", "Light spear, short bow"],
    [15, "Sanador de Campana", 3, "INT +2, CHA +1", "First Aid, Lore, Butchering", "Medical kit, bandages"],
    [16, "Apotecario Alquimista", 3, "INT +2, WIS +1", "Glassmaking, Foraging, First Aid", "Glass vials, alchemy kit"],
    [17, "Monje Copista", 3, "INT +2, CHA +1", "Lore, Cooking, Lightfooted", "Writing tools, staff"],
    [18, "Cobrador de Diezmos", 3, "CHA +2, INT +1", "Lore, Fitness, Nimble", "Coin scale, silver pouch"],
    [19, "Heraldo de la Corte", 3, "CHA +2, DEX +1", "Nimble, Lore, Running", "Bronze horn, tabard"],
    [20, "Cazador de Ratas", 4, "WIS +2, DEX +1", "Trapping, Lightfooted, Short Blade", "Leather sling, hooked staff"],
    [21, "Ladron de Tumbas", 4, "WIS +2, STR +1", "Knapping, Strength, Lightfooted", "Shovel, hooked rope"],
    [22, "Contrabandista de Ribera", 4, "DEX +2, WIS +1", "Lightfooted, Sneaking, Fishing", "Defense dagger, lantern"],
    [23, "Corta-bolsas", 4, "DEX +2, WIS +1", "Lightfooted, Sneaking, Short Blade", "Hidden knife, lockpicks"],
    [24, "Proscrito del Bosque", 4, "STR +2, WIS +1", "Axe, Trapping, Sneaking", "Wooden club, fur cloak"]
]

# -------------------------------------------------------------------------
# Node references (resolved in _ready)
# -------------------------------------------------------------------------
@onready var step_dots: Array = [
    $ModalCard/StepHeader/StepDot1,
    $ModalCard/StepHeader/StepDot2,
    $ModalCard/StepHeader/StepDot3,
    $ModalCard/StepHeader/StepDot4,
    $ModalCard/StepHeader/StepDot5
]
@onready var step_label: Label = $ModalCard/StepHeader/StepLabel
@onready var step_body: Control = $ModalCard/StepBody
@onready var step1_culture: VBoxContainer = $ModalCard/StepBody/Step1_Culture
@onready var step2_name: VBoxContainer = $ModalCard/StepBody/Step2_Name
@onready var step3_class: VBoxContainer = $ModalCard/StepBody/Step3_Class
@onready var step4_traits: VBoxContainer = $ModalCard/StepBody/Step4_Traits
@onready var step5_confirm: VBoxContainer = $ModalCard/StepBody/Step5_Confirm
@onready var culture_list: VBoxContainer = $ModalCard/StepBody/Step1_Culture/CultureList
@onready var suggestion_list: VBoxContainer = $ModalCard/StepBody/Step2_Name/SuggestionList
@onready var suggestion_status: Label = $ModalCard/StepBody/Step2_Name/SuggestionStatus
@onready var regenerate_btn: Button = $ModalCard/StepBody/Step2_Name/RegenerateNames
@onready var name_input: LineEdit = $ModalCard/StepBody/Step2_Name/NameInput
@onready var name_error: Label = $ModalCard/StepBody/Step2_Name/NameErrorLabel
@onready var class_tabs: TabContainer = $ModalCard/StepBody/Step3_Class/ClassTabs
@onready var traits_list: VBoxContainer = $ModalCard/StepBody/Step4_Traits/TraitsList
@onready var no_traits_label: Label = $ModalCard/StepBody/Step4_Traits/NoTraitsLabel
@onready var summary_name: Label = $ModalCard/StepBody/Step5_Confirm/SummaryContainer/SummaryName
@onready var summary_culture: Label = $ModalCard/StepBody/Step5_Confirm/SummaryContainer/SummaryCulture
@onready var summary_faction: Label = $ModalCard/StepBody/Step5_Confirm/SummaryContainer/SummaryFaction
@onready var summary_class: Label = $ModalCard/StepBody/Step5_Confirm/SummaryContainer/SummaryClass
@onready var summary_traits: Label = $ModalCard/StepBody/Step5_Confirm/SummaryContainer/SummaryTraits
@onready var error_panel: Panel = $ModalCard/ErrorPanel
@onready var error_label: Label = $ModalCard/ErrorPanel/ErrorLabel
@onready var back_btn: Button = $ModalCard/FooterRow/BackButton
@onready var start_over_btn: Button = $ModalCard/FooterRow/StartOverButton
@onready var footer_spacer: Control = $ModalCard/FooterRow/FooterSpacer
@onready var next_btn: Button = $ModalCard/FooterRow/NextButton

# The Rust CharacterCreationScreen node (THIS node — the script extends it).
# Because this GDScript extends the Control-derived Rust class, $. refers to
# the Rust node itself. We call Rust #[func] methods on self directly.
var _regen_cooldown: float = 0.0
var _selected_culture_id: int = -1
var _selected_class_id: int = -1
var _culture_buttons: Array = []
var _class_buttons: Array = []

# Step heading copy (UI-SPEC §Copywriting Contract)
const STEP_HEADINGS: Array = [
    "Choose your culture",
    "Choose your name",
    "Choose your origin",
    "Inherited traits",
    "Ready to begin?"
]

func _ready() -> void:
    _build_culture_list()
    _build_class_tabs()
    _connect_signals()
    update_step_visibility()
    update_footer_state()

func _process(delta: float) -> void:
    # Regenerate-names debounce cooldown (T-03.1-13).
    if _regen_cooldown > 0.0:
        _regen_cooldown -= delta
        if _regen_cooldown <= 0.0:
            regenerate_btn.disabled = false

    # Poll pending suggestions (when CharacterCreationScreen.get_current_step() == 2).
    if get_current_step() == 2:
        _refresh_suggestion_buttons()

    # Keep footer in sync with Rust state (creation_pending check).
    if get_current_step() == 5 and is_creation_pending():
        next_btn.text = "Creating..."
        next_btn.disabled = true
    elif get_current_step() < 5:
        next_btn.text = "Next"

# -------------------------------------------------------------------------
# Build UI
# -------------------------------------------------------------------------

func _build_culture_list() -> void:
    for i in range(CULTURE_NAMES.size()):
        var btn := Button.new()
        btn.text = CULTURE_NAMES[i]
        btn.custom_minimum_size = Vector2(0, 32)
        btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
        # Capture index in closure via array
        var culture_id := i
        btn.pressed.connect(func(): _on_culture_selected(culture_id))
        culture_list.add_child(btn)
        _culture_buttons.append(btn)

func _build_class_tabs() -> void:
    # Tab names match estrato indices
    var tab_names := ["Rural", "Urbano", "Enlistado", "Instruido", "Marginal"]
    for entry in CLASS_DATA:
        var class_id: int = entry[0]
        var class_label: String = entry[1]
        var estrato_tab: int = entry[2]
        var stat_label_txt: String = entry[3]
        var skills_txt: String = entry[4]
        var equipment_txt: String = entry[5]

        var container: VBoxContainer = class_tabs.get_tab_control(estrato_tab) as VBoxContainer
        if container == null:
            continue

        var card := Button.new()
        card.custom_minimum_size = Vector2(0, 72)
        card.text = "%s\n%s\n%s\n%s" % [class_label, stat_label_txt, skills_txt, equipment_txt]
        card.alignment = HORIZONTAL_ALIGNMENT_LEFT
        card.autowrap_mode = TextServer.AUTOWRAP_WORD_SMART

        var cid := class_id
        card.pressed.connect(func(): _on_class_selected(cid))
        container.add_child(card)
        _class_buttons.append(card)

func _connect_signals() -> void:
    name_input.text_changed.connect(_on_name_text_changed)
    regenerate_btn.pressed.connect(_on_regenerate_names)
    back_btn.pressed.connect(_on_back_pressed)
    next_btn.pressed.connect(_on_next_pressed)
    start_over_btn.pressed.connect(_on_start_over)

# -------------------------------------------------------------------------
# Signal handlers
# -------------------------------------------------------------------------

func _on_culture_selected(culture_id: int) -> void:
    _selected_culture_id = culture_id
    set_culture(culture_id)
    # Update button visual (highlight selected)
    for i in range(_culture_buttons.size()):
        var btn: Button = _culture_buttons[i]
        if i == culture_id:
            btn.modulate = Color(0.941, 0.925, 0.831, 1)
        else:
            btn.modulate = Color(0.910, 0.894, 0.816, 0.8)
    update_footer_state()

func _on_class_selected(class_id: int) -> void:
    _selected_class_id = class_id
    set_class(class_id)
    for btn: Button in _class_buttons:
        btn.modulate = Color(1, 1, 1, 0.8)
    # Highlight selected card (find by index)
    var card_index := 0
    for entry in CLASS_DATA:
        if entry[0] == class_id:
            break
        card_index += 1
    if card_index < _class_buttons.size():
        _class_buttons[card_index].modulate = Color(0.941, 0.925, 0.831, 1)
    update_footer_state()

func _on_name_text_changed(new_text: String) -> void:
    # Auto-capitalize first character.
    if new_text.length() > 0:
        var capitalized := new_text[0].to_upper() + new_text.substr(1)
        if capitalized != new_text:
            name_input.text = capitalized
            name_input.caret_column = capitalized.length()
            return

    # Validate: only alphabetic characters allowed.
    var error := _validate_name_partial(new_text)
    if error != "":
        name_error.text = error
        name_error.visible = true
    else:
        name_error.visible = false
        set_name(new_text)

    update_footer_state()

func _validate_name_partial(text: String) -> String:
    if text.length() == 0:
        return ""
    for ch in text:
        if not ch.to_upper().unicode_at(0) in range(65, 91) and not ch.to_lower().unicode_at(0) in range(97, 123):
            if ch != " " and ch != "-" and ch != "'":
                return "Name must contain only letters."
    # Check for consecutive repeated characters (3+ same in a row)
    for i in range(text.length() - 2):
        if text[i] == text[i + 1] and text[i + 1] == text[i + 2]:
            return "Name contains repeated letters."
    return ""

func _on_regenerate_names() -> void:
    if _selected_culture_id >= 0:
        set_culture(_selected_culture_id)  # Re-sends RequestNameSuggestions
        regenerate_btn.disabled = true
        _regen_cooldown = 1.0  # 1-second debounce (T-03.1-13)

func _on_back_pressed() -> void:
    go_back()
    update_step_visibility()
    update_footer_state()

func _on_next_pressed() -> void:
    var step := get_current_step()
    if step == 5:
        if not is_creation_pending():
            _update_confirm_summary()
            confirm_creation()
            next_btn.text = "Creating..."
            next_btn.disabled = true
    else:
        # Advance only if current step valid (Rust checks, but also guard here).
        if is_step_valid():
            advance_step()
            update_step_visibility()
            update_footer_state()

func _on_start_over() -> void:
    reset()
    _selected_culture_id = -1
    _selected_class_id = -1
    name_input.text = ""
    name_error.visible = false
    error_panel.visible = false
    # Reset culture button highlighting.
    for btn: Button in _culture_buttons:
        btn.modulate = Color(0.910, 0.894, 0.816, 1)
    # Reset class button highlighting.
    for btn: Button in _class_buttons:
        btn.modulate = Color(1, 1, 1, 1)
    update_step_visibility()
    update_footer_state()

# -------------------------------------------------------------------------
# Step visibility
# -------------------------------------------------------------------------

func update_step_visibility() -> void:
    var step := get_current_step()
    step1_culture.visible = (step == 1)
    step2_name.visible = (step == 2)
    step3_class.visible = (step == 3)
    step4_traits.visible = (step == 4)
    step5_confirm.visible = (step == 5)

    # Update step dot colors (active = accent, inactive = muted).
    var accent_color := Color(0.941, 0.925, 0.831, 1)
    var inactive_color := Color(0.4, 0.4, 0.4, 0.6)
    for i in range(step_dots.size()):
        step_dots[i].color = accent_color if i < step else inactive_color

    # Update step heading label.
    step_label.text = STEP_HEADINGS[step - 1]

    # Show suggestions if entering step 2.
    if step == 2:
        _refresh_suggestion_buttons()

    # Show Start Over only on step 5.
    start_over_btn.visible = (step == 5)
    # Update Next button label.
    if step == 5:
        next_btn.text = "Create Character"
    else:
        next_btn.text = "Next"

    # Refresh confirm summary when entering step 5.
    if step == 5:
        _update_confirm_summary()

func update_footer_state() -> void:
    var step := get_current_step()
    back_btn.visible = (step > 1)
    var valid := is_step_valid()
    next_btn.disabled = not valid or is_creation_pending()

# -------------------------------------------------------------------------
# Name suggestions
# -------------------------------------------------------------------------

func _refresh_suggestion_buttons() -> void:
    var names := get_suggested_names()
    if names.size() == 0:
        suggestion_status.text = "Generating names..."
        suggestion_status.visible = true
        # Clear old buttons.
        for child in suggestion_list.get_children():
            child.queue_free()
        return

    suggestion_status.visible = false
    # Rebuild suggestion buttons only if count changed.
    var current_count := suggestion_list.get_child_count()
    if current_count != names.size():
        for child in suggestion_list.get_children():
            child.queue_free()
        for i in range(names.size()):
            var name_str: String = names[i]
            var btn := Button.new()
            btn.text = name_str
            btn.custom_minimum_size = Vector2(0, 28)
            btn.alignment = HORIZONTAL_ALIGNMENT_LEFT
            btn.pressed.connect(func(): _on_suggestion_selected(name_str))
            suggestion_list.add_child(btn)

func _on_suggestion_selected(name_str: String) -> void:
    name_input.text = name_str
    set_name(name_str)
    name_error.visible = false
    update_footer_state()

# -------------------------------------------------------------------------
# Confirm summary
# -------------------------------------------------------------------------

func _update_confirm_summary() -> void:
    var step_data := _get_current_selections()
    summary_name.text = "Name: " + step_data[0]
    summary_culture.text = "Culture: " + step_data[1]
    summary_faction.text = "Faction: —"  # Filled by server response in future
    summary_class.text = "Origin: " + step_data[2]
    summary_traits.text = "Traits: none (server will roll on creation)"

func _get_current_selections() -> Array:
    var name_str := name_input.text if name_input.text != "" else "—"
    var culture_name: String = CULTURE_NAMES[_selected_culture_id] if _selected_culture_id >= 0 else "—"
    var class_label := ""
    if _selected_class_id >= 0:
        for entry in CLASS_DATA:
            if entry[0] == _selected_class_id:
                class_label = entry[1]
                break
    if class_label == "":
        class_label = "—"
    return [name_str, culture_name, class_label]

# -------------------------------------------------------------------------
# Error display (called externally when CharacterCreationFailed arrives)
# -------------------------------------------------------------------------

func show_creation_error(reason: String) -> void:
    error_panel.visible = true
    error_label.text = "Character creation failed: %s\nPlease go back and try again." % reason

func _find_net_client() -> Object:
    var root := get_tree().root
    var main := root.get_node_or_null("Main")
    if main == null:
        return null
    var macro_view := main.get_node_or_null("MacroView")
    if macro_view == null:
        return null
    return macro_view.get_node_or_null("NetClient")
