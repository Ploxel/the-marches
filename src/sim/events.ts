import type { EntityId } from "./state/EntityId";
import type { TileCoord } from "./state/components/InfluenceSource";

// Minimal pub/sub event bus for cross-system decoupling (01-RESEARCH.md
// Pattern 3). Not wired to anything yet — later plans emit/consume these.
export interface EventPayloads {
  TileCaptured: { tile: TileCoord; newOwner: EntityId };
  RealmEliminated: { realmId: EntityId };
  DominanceReached: { realmId: EntityId };
}

type EventName = keyof EventPayloads;
type Handler<E extends EventName> = (payload: EventPayloads[E]) => void;

export class EventBus {
  private handlers = new Map<EventName, Handler<EventName>[]>();

  on<E extends EventName>(eventName: E, handler: Handler<E>): void {
    const existing = this.handlers.get(eventName) ?? [];
    existing.push(handler as Handler<EventName>);
    this.handlers.set(eventName, existing);
  }

  emit<E extends EventName>(eventName: E, payload: EventPayloads[E]): void {
    const existing = this.handlers.get(eventName);
    if (!existing) return;
    for (const handler of existing) {
      (handler as Handler<E>)(payload);
    }
  }
}
