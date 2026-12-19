import MessengerProvider from './MessengerProvider'
import type { MessengerEmitter as MessengerEmitterInterface } from '../types/messenger'


/**
 * Class for emitting events through the messenger.
 * Provides a method to emit events to subscribers through the messenger.
 */
export default class MessengerEmitter extends MessengerProvider implements MessengerEmitterInterface {
    /**
     * Emits an event to all subscribers.
     * @param payload The payload to emit.
     */
    emit(channel: string, payload: unknown, scope?: string): boolean {
        return this.messenger.send(channel, payload, scope)
    }
}