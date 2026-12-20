import { describe, it } from 'vitest'
import EventsEmitter from '../events/EventsEmitter'
import { createEventsSubscriber } from '../factories/events-subscriber'
import { createMessengerRegistry } from '../factories/messenger-registry'
import MessengerProvider from '../services/MessengerProvider'
import type { Store } from 'pinia'
import type { StoreEventsGateway } from '../types/orchestration-events'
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

    describe('store event gateway payload', () => {
        it('accepts deferred event data and rejects other payloads', () => {
            const gateway = null as unknown as StoreEventsGateway
            const store = null as unknown as Store

            gateway.emit(store, 'event', () => ({ value: 1 }))
            gateway.emit(store, 'event', () => ['value'])
            // @ts-expect-error Event payloads must be objects or arrays.
            gateway.emit(store, 'event', () => 1)
            // @ts-expect-error The gateway accepts deferred payloads only.
            gateway.emit(store, 'event', { value: 1 })
        })
    })
})
