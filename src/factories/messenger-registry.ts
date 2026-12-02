import Messenger from '../services/Messenger'
import type MessengerSubscriber from '../services/MessengerSubscriber'
import type MessengerEmitter from '../services/MessengerEmitter'

/**
 * Factory function to create a messenger registry.
 * Provides an emitter and a method to create subscribers with unique IDs.
 * @template S The type of the messenger subscriber.
 * @template E The type of the messenger emitter.
 * @param createSubscriber The factory function to create subscribers.
 * @param Emitter The constructor for the messenger emitter..
 * @returns An object containing the emitter and a method to create subscribers.
 */
export function createMessengerRegistry<
    S extends MessengerSubscriber,
    E extends MessengerEmitter
>(
    createSubscriber: (messenger: Messenger) => (id: string, optionalArgs?: unknown[]) => S,
    Emitter: new (messenger: Messenger) => E
) {
    const messenger = new Messenger()

    return {
        emitter: new Emitter(messenger),
        createSubscriber: createSubscriber(messenger)
    }
}