import MessengerEmitter from '../services/MessengerEmitter'
import type { StoreEvent } from '../types/events'

/**
 * Emits events through the messenger.
 */
export default class EventsEmitter extends MessengerEmitter {
    emitEvent(event: StoreEvent): boolean {
        return super.emit(event.name, event, event.instanceId)
    }
}