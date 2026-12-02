import { describe, it } from 'vitest'
import EventsEmitter from '../events/EventsEmitter'
import { createEventsSubscriber } from '../factories/events-subscriber'
import { createMessengerRegistry } from '../factories/messenger-registry'
import MessengerProvider from '../services/MessengerProvider'
import type { StoreEvent } from '../types/events'

class ProviderWithoutEmit extends MessengerProvider { }
class ProviderWithIncompatibleEmit extends MessengerProvider {
    emit(_event: StoreEvent): void { }
}

describe('messenger registry emitter contract', () => {
    it('requires an emitter with the messenger emit signature', () => {
        const createSubscriber = (messenger: MessengerProvider['messenger']) =>
            (id: string) => createEventsSubscriber(messenger, id)

        createMessengerRegistry(createSubscriber, EventsEmitter)
        // @ts-expect-error A messenger provider without emit is not an emitter.
        createMessengerRegistry(createSubscriber, ProviderWithoutEmit)
        // @ts-expect-error The event-only signature does not satisfy the messenger contract.
        createMessengerRegistry(createSubscriber, ProviderWithIncompatibleEmit)
    })
})
