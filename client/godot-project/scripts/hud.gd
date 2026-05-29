## HUD GDScript — updates connection status, player list, and cell hover tooltip.
##
## Receives signals from NetClient (connected/disconnected) and MacroView (cell_hovered).
## All game logic lives in gdext Rust; this script only wires UI signals and updates labels.

extends Control

@onready var connection_status: Label = $ConnectionStatus
@onready var player_list: VBoxContainer = $PlayerList
@onready var hover_tooltip: PanelContainer = $HoverTooltip
@onready var tooltip_label: Label = $HoverTooltip/TooltipLabel

func _ready() -> void:
    # Connect to NetClient signals if present in the scene tree.
    var net_client = _find_net_client()
    if net_client:
        # NetClient emits "connected" / "disconnected" signals when connection state changes.
        # These signals are defined in net_client.rs via #[signal].
        # For P2, we poll connected status in _process instead of signals.
        pass
    update_status(false)

func _process(_delta: float) -> void:
    # Poll NetClient connected state each frame via the GDScript-callable method.
    var net_client = _find_net_client()
    if net_client:
        update_status(net_client.is_connected_to_server())

## Update the connection status label.
func update_status(is_connected: bool) -> void:
    if is_connected:
        connection_status.text = "Connected"
        connection_status.modulate = Color(0.3, 1.0, 0.3, 1.0)
    else:
        connection_status.text = "Disconnected"
        connection_status.modulate = Color(1.0, 0.3, 0.3, 1.0)

## Show the cell hover tooltip with cell info.
## Called from MacroView (or directly in P2).
func show_tooltip(cell_name: String, owner: String, biome: String) -> void:
    tooltip_label.text = "Cell: %s | Owner: %s | Biome: %s" % [cell_name, owner, biome]
    hover_tooltip.visible = true

## Hide the cell hover tooltip.
func hide_tooltip() -> void:
    hover_tooltip.visible = false

## Add a player entry to the player list panel.
func add_player(player_name: String) -> void:
    var label = Label.new()
    label.text = "- " + player_name
    label.modulate = Color(0.9, 0.9, 0.7, 1.0)
    player_list.add_child(label)

## Clear all player entries from the player list panel.
func clear_players() -> void:
    for child in player_list.get_children():
        if child.name != "PlayerListLabel":
            child.queue_free()

## Find the NetClient node in the scene tree (sibling via Main > MacroView > NetClient).
func _find_net_client() -> Object:
    var root = get_tree().root
    var main = root.get_node_or_null("Main")
    if main == null:
        return null
    var macro_view = main.get_node_or_null("MacroView")
    if macro_view == null:
        return null
    return macro_view.get_node_or_null("NetClient")
