import { getStoreInstanceId } from '../utils/store'
import type { EventPublisher, EventPublisherOptions, EventRegistry, StoreEvent } from '../types/events'

export function publishEvent(registry: EventRegistry | undefined, event: StoreEvent): boolean {
    const emitter = registry?.emitter
    if (!emitter?.messenger.hasSubscribersForChannel(event.name)) { return false }
    if (!emitter.messenger.hasSubscribers(event.name, event.instanceId)) { return false }
    return emitter.emitEvent(event)
}

/** Publishes events for a source, optionally scoped to a store instance. */
export function createEventPublisher(registry: EventRegistry, options: EventPublisherOptions): EventPublisher {
    return {
        emit(name, payload) {
            if (!registry.emitter.messenger.hasSubscribersForChannel(name)) { return false }
            const instanceId = options.store ? getStoreInstanceId(options.store) : undefined
            return publishEvent(registry, {
                name,
                source: options.source,
                scope: options.scope ?? options.store?.$id,
                instanceId,
                payloadFormat: 'data',
                payload
            })
        }
    }
}
