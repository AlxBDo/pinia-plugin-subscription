import { MessengerEmitter } from '../services/messengerProvider'
import type { StoreEvent } from '../types/events'

/**
 * Emits events through the messenger.
 */
export default class EventsEmitter extends MessengerEmitter {
    emitEvent(event: StoreEvent): void {
        super.emit(event.name, event, event.instanceId)
    }
}