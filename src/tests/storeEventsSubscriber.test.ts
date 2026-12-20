import { describe, expect, it, vi } from 'vitest'
import EventSubscription from '../events/EventsSubscription'
import StoreEvent from '../events/StoreEvent'
import { createEventsRegistry } from '../factories/events-registry'
import { createEventPublisher } from '../factories/event-publisher'
import type { Store } from 'pinia'

describe('EventsSubscriber', () => {
    it('publishes deferred events only to matching store instances', () => {
        const registry = createEventsRegistry()
        const firstStore = { $id: 'cart' } as Store
        const secondStore = { $id: 'cart' } as Store
        const first = createEventPublisher(registry, { source: 'plugin', store: firstStore })
        const second = createEventPublisher(registry, { source: 'plugin', store: secondStore })
        const payload = vi.fn(() => ({ value: 1 }))
        expect(first.emit('ready', payload)).toBe(false)
        expect(payload).not.toHaveBeenCalled()

        const capture = vi.fn()
        const all = registry.createSubscriber('all')
        all.addSubscription('ready', capture)
        expect(first.emit('ready', payload)).toBe(true)
        const event = capture.mock.calls[0]![0]
        expect(event).toMatchObject({ name: 'ready', source: 'plugin', scope: 'cart' })
        const targeted = registry.createSubscriber('target')
        const handler = vi.fn()
        targeted.addSubscription('ready', handler, { instanceId: event.instanceId })
        all.unsubscribe()
        expect(second.emit('ready', payload)).toBe(false)
        expect(first.emit('ready', payload)).toBe(true)
        expect(handler).toHaveBeenCalledOnce()
        expect(payload).not.toHaveBeenCalled()
        targeted.unsubscribe()
    })
    it('keeps a store event registered until every owner removes it', () => {
        const registry = createEventsRegistry().subscriptionsRegistry
        const store = { $id: 'cart' } as Store
        registry.add(store, 'created')
        registry.add(store, 'created')
        registry.remove(store, 'created')
        expect(registry.has(store, 'created')).toBe(true)
        registry.remove(store, 'created')
        expect(registry.has(store, 'created')).toBe(false)
    })

    it('forwards both the messenger contract and event adapter with their routing arguments', () => {
        const registry = createEventsRegistry()
        const send = vi.spyOn(registry.emitter.messenger, 'send')
        const event = new StoreEvent('created', { instanceId: 'instance-a' })

        registry.emitter.emitEvent(event)
        registry.emitter.emit('custom', event, 'instance-b')

        expect(send).toHaveBeenNthCalledWith(1, 'created', event, 'instance-a')
        expect(send).toHaveBeenNthCalledWith(2, 'custom', event, 'instance-b')
    })

    it('receives matching events from subscriptions provided at construction', () => {
        const registry = createEventsRegistry()
        const handler = vi.fn()
        const subscriber = registry.createSubscriber('subscriber-a', [
            new EventSubscription('created', handler, { scope: 'store-a', instanceId: 'instance-a' })
        ])
        const event = new StoreEvent('created', { scope: 'store-a', instanceId: 'instance-a' })

        registry.emitter.emitEvent(new StoreEvent('other', { scope: 'store-a', instanceId: 'instance-a' }))
        registry.emitter.emitEvent(new StoreEvent('created', { scope: 'store-b', instanceId: 'instance-a' }))
        registry.emitter.emitEvent(new StoreEvent('created', { scope: 'store-a', instanceId: 'instance-b' }))
        registry.emitter.emitEvent(event)

        expect(handler).toHaveBeenCalledOnce()
        expect(handler).toHaveBeenCalledWith(event)
        subscriber.unsubscribe()
    })

    it('keeps multiple subscriptions for the same event', () => {
        const registry = createEventsRegistry()
        const subscriber = registry.createSubscriber('subscriber-a')
        const first = vi.fn()
        const second = vi.fn()
        const event = new StoreEvent('created')
        subscriber.addSubscription('created', first)
        subscriber.addSubscription('created', second)

        registry.emitter.emitEvent(event)

        expect(first).toHaveBeenCalledWith(event)
        expect(second).toHaveBeenCalledWith(event)
        subscriber.unsubscribe()
    })

    it('clears subscriptions and stops receiving events after unsubscribe', () => {
        const registry = createEventsRegistry()
        const subscriber = registry.createSubscriber('subscriber-a')
        const handler = vi.fn()
        subscriber.addSubscription('created', handler)
        subscriber.clear()
        registry.emitter.emitEvent(new StoreEvent('created'))
        expect(handler).not.toHaveBeenCalled()

        subscriber.addSubscription('created', handler)
        registry.emitter.emitEvent(new StoreEvent('created'))
        expect(handler).toHaveBeenCalledOnce()
        subscriber.unsubscribe()
        registry.emitter.emitEvent(new StoreEvent('created'))
        expect(handler).toHaveBeenCalledOnce()
    })

    it('routes by event name and store instance without visiting unrelated subscribers', () => {
        const registry = createEventsRegistry()
        const target = registry.createSubscriber('target')
        const otherInstance = registry.createSubscriber('other-instance')
        const otherEvent = registry.createSubscriber('other-event')
        const unscoped = registry.createSubscriber('unscoped')
        const handler = vi.fn()
        target.addSubscription('created', handler, { instanceId: 'instance-a' })
        otherInstance.addSubscription('created', vi.fn(), { instanceId: 'instance-b' })
        otherEvent.addSubscription('updated', vi.fn(), { instanceId: 'instance-a' })
        unscoped.addSubscription('created', handler)
        const targetReceive = vi.spyOn(target, 'receive')
        const otherInstanceReceive = vi.spyOn(otherInstance, 'receive')
        const otherEventReceive = vi.spyOn(otherEvent, 'receive')

        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'instance-a' }))

        expect(targetReceive).toHaveBeenCalledOnce()
        expect(otherInstanceReceive).not.toHaveBeenCalled()
        expect(otherEventReceive).not.toHaveBeenCalled()
        expect(handler).toHaveBeenCalledTimes(2)
    })

    it('deduplicates delivery across matching channels and replaces initial subscriptions', () => {
        const registry = createEventsRegistry()
        const subscriber = registry.createSubscriber('subscriber')
        const wildcard = vi.fn()
        const named = vi.fn()
        const receive = vi.spyOn(subscriber, 'receive')
        subscriber.subscriptions = [
            { subscribed: () => true, consume: wildcard },
            new EventSubscription('created', named, { instanceId: 'instance-a' })
        ]

        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'instance-a' }))
        expect(receive).toHaveBeenCalledOnce()
        expect(wildcard).toHaveBeenCalledOnce()
        expect(named).toHaveBeenCalledOnce()

        subscriber.subscriptions = [new EventSubscription('updated', named)]
        receive.mockClear()
        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'instance-a' }))
        expect(receive).not.toHaveBeenCalled()
        registry.emitter.emitEvent(new StoreEvent('updated'))
        expect(named).toHaveBeenCalledTimes(2)
        subscriber.unsubscribe()
        registry.emitter.emitEvent(new StoreEvent('updated'))
        expect(named).toHaveBeenCalledTimes(2)
    })

    it('removes all routes on clear and unsubscribe and allows reuse after clear', () => {
        const registry = createEventsRegistry()
        const subscriber = registry.createSubscriber('subscriber')
        const receive = vi.spyOn(subscriber, 'receive')
        subscriber.addSubscription('created', vi.fn(), { instanceId: 'a' })
        subscriber.addSubscription('updated', vi.fn(), { instanceId: 'b' })
        subscriber.clear()
        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'a' }))
        registry.emitter.emitEvent(new StoreEvent('updated', { instanceId: 'b' }))
        expect(receive).not.toHaveBeenCalled()

        subscriber.addSubscription('created', vi.fn(), { instanceId: 'a' })
        subscriber.unsubscribe()
        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'a' }))
        expect(receive).not.toHaveBeenCalled()
    })

    it('preserves subscriber creation order across scoped and unscoped routes', () => {
        const registry = createEventsRegistry()
        const first = registry.createSubscriber('first')
        const second = registry.createSubscriber('second')
        const order: string[] = []
        second.addSubscription('created', () => order.push('second'))
        first.addSubscription('created', () => order.push('first'), { instanceId: 'a' })

        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'a' }))

        expect(order).toEqual(['first', 'second'])
    })

    it('clears each subscriber only once even when it has multiple routes', () => {
        const registry = createEventsRegistry()
        const subscriber = registry.createSubscriber('subscriber')
        const handler = vi.fn()
        subscriber.addSubscription('created', handler, { instanceId: 'a' })
        subscriber.addSubscription('updated', handler)
        const clear = vi.spyOn(subscriber, 'clear')

        subscriber.messenger.clearSubscribers()
        expect(clear).toHaveBeenCalledOnce()
        registry.emitter.emitEvent(new StoreEvent('created', { instanceId: 'a' }))
        registry.emitter.emitEvent(new StoreEvent('updated'))
        expect(handler).not.toHaveBeenCalled()

        subscriber.addSubscription('created', handler)
        registry.emitter.emitEvent(new StoreEvent('created'))
        expect(handler).toHaveBeenCalledOnce()
    })
})
