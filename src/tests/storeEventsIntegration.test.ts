import { createPinia, defineStore } from 'pinia'
import { createApp } from 'vue'
import { describe, expect, it, vi } from 'vitest'
import StoreSubscriber from '../subscribers/StoreSubscriber'
import PluginOrchestrator from '../orchestration/PluginOrchestrator'
import EnhancedStore from '../enhanced-store/EnhancedStore'
import { PLUGIN, STORE } from '../dictionaries/plugin-subscription-event'
import { createEventsRegistry } from '../factories/events-registry'
import { getStoreInstanceId } from '../utils/store'

import type { PiniaPluginContext, Store as PiniaStore } from 'pinia'
import type { PluginOptions } from '../types/plugin'
import type { EnhancedStoreOptions } from '../types/enhanced-store'
import type { StoreEvent } from '../types/events'

function resolvePayload(event: StoreEvent) {
    return typeof event.payload === 'function' ? event.payload() : event.payload
}

describe('Store event subscriptions', () => {
    it('hooks actions for directly registered instance-scoped observers', () => {
        const registry = createEventsRegistry()
        const firstPinia = createPinia()
        const secondPinia = createPinia()
        const useStore = defineStore('scoped', { actions: { run() {} } })
        const first = useStore(firstPinia)
        const second = useStore(secondPinia)
        const handler = vi.fn()
        const observer = registry.createSubscriber('direct')
        observer.addSubscription(STORE.ACTION_BEFORE, handler, { instanceId: getStoreInstanceId(first) })
        const plugin = new PluginOrchestrator([{ name: 'plugin', invoke: () => true }], { eventsRegistry: registry })
        const app = createApp({})
        plugin.plugin({ app, pinia: firstPinia, store: first, options: { actions: {} } })
        plugin.plugin({ app, pinia: secondPinia, store: second, options: { actions: {} } })

        second.run()
        expect(handler).not.toHaveBeenCalled()
        first.run()
        expect(handler).toHaveBeenCalledOnce()
        expect(handler.mock.calls[0]![0]).toMatchObject({
            scope: 'scoped', instanceId: getStoreInstanceId(first)
        })
        observer.unsubscribe()
        first.$dispose()
        second.$dispose()
    })

    it('delivers the first event to a registry observer registered before plugin execution', () => {
        const registry = createEventsRegistry()
        const events: string[] = []
        const starts = vi.fn()
        const observer = registry.createSubscriber('observer', [{
            subscribed: () => true,
            consume: event => { events.push(event.name) }
        }])
        const namedObserver = registry.createSubscriber('named-observer')
        namedObserver.addSubscription(PLUGIN.EXECUTION.START, starts)
        const pinia = createPinia()
        const store = defineStore('observed', {})(pinia)
        const plugin = new PluginOrchestrator([{ name: 'plugin', invoke: () => true }], { eventsRegistry: registry })

        plugin.plugin({ app: createApp({}), pinia, store, options: { actions: {} } })
        expect(events[0]).toBe(PLUGIN.EXECUTION.START)
        expect(events).toContain(PLUGIN.EXECUTION.END)
        expect(starts).toHaveBeenCalledOnce()

        observer.unsubscribe()
        namedObserver.unsubscribe()
        events.length = 0
        store.$dispose()
        expect(events).toEqual([])
    })

    it('calls every store disposal hook with its instance before clearing subscriptions', () => {
        const pinia = createPinia()
        const store = defineStore('dispose-hooks', {})(pinia)
        const hooks: string[] = []

        class DisposableStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false

            constructor(piniaStore: PiniaStore, options: EnhancedStoreOptions) {
                super(piniaStore, options)
                this.onDispose(store => hooks.push(store.$id))
            }
        }
        class FirstPlugin extends StoreSubscriber<DisposableStore> {
            protected _name = 'first'
            constructor() { super(DisposableStore.customizeStore.bind(DisposableStore)) }
        }
        class SecondPlugin extends StoreSubscriber<DisposableStore> {
            protected _name = 'second'
            constructor() { super(DisposableStore.customizeStore.bind(DisposableStore)) }
        }
        new PluginOrchestrator([new FirstPlugin(), new SecondPlugin()]).plugin({
            app: createApp({}), pinia, store, options: { actions: {}, storeOptions: {} }
        })

        store.$dispose()
        expect(hooks).toEqual(['dispose-hooks', 'dispose-hooks'])
    })

    it('cleans only a failed instance and continues delivering other subscribers', () => {
        const pinia = createPinia()
        const store = defineStore('failed-init', { actions: { run() {} } })(pinia)
        const eventsRegistry = createEventsRegistry()
        const healthyEvents = vi.fn()
        const failedEvents = vi.fn()
        const healthyCleanup = vi.fn()
        const failedCleanup = vi.fn()
        const laterInvoke = vi.fn().mockReturnValue(true)
        const error = new Error('initialization failed')
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})

        class HealthyStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false
            protected override init(): void {
                this.addEventSubscription(STORE.ACTION_BEFORE, healthyEvents)
                this.onDispose(healthyCleanup)
            }
        }
        class FailedStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false
            protected override init(): void {
                this.addEventSubscription(STORE.ACTION_BEFORE, failedEvents)
                this.onDispose(failedCleanup)
                throw error
            }
        }
        class HealthySubscriber extends StoreSubscriber<HealthyStore> {
            protected _name = 'healthy'
            constructor() { super(HealthyStore) }
        }
        class FailedSubscriber extends StoreSubscriber<FailedStore> {
            protected _name = 'failed'
            constructor() { super(FailedStore) }
            override hydrate = vi.fn()
        }
        const healthy = new HealthySubscriber()
        const failed = new FailedSubscriber()
        const plugin = new PluginOrchestrator([
            healthy,
            failed,
            { name: 'later', invoke: laterInvoke },
        ], { eventsRegistry })

        plugin.plugin({ app: createApp({}), pinia, store, options: { actions: {}, storeOptions: {} } })
        expect(failed.getStoreInstance(store)).toBeUndefined()
        expect(healthy.getStoreInstance(store)).toBeDefined()
        expect(failed.hydrate).not.toHaveBeenCalled()
        expect(laterInvoke).toHaveBeenCalledOnce()
        expect(log).toHaveBeenCalledWith(error)
        expect(failedCleanup).toHaveBeenCalledOnce()
        expect(healthyCleanup).not.toHaveBeenCalled()

        store.run()
        expect(healthyEvents).toHaveBeenCalledOnce()
        expect(failedEvents).not.toHaveBeenCalled()
        store.$dispose()
        expect(healthyCleanup).toHaveBeenCalledOnce()
        expect(failedCleanup).toHaveBeenCalledOnce()
        log.mockRestore()
    })

    it('isolates events and disposal for store instances with the same id', () => {
        const useStore = defineStore('shared-id', {
            actions: { run() { return 42 } }
        })
        const firstPinia = createPinia()
        const secondPinia = createPinia()
        const firstStore = useStore(firstPinia)
        const secondStore = useStore(secondPinia)
        const firstEvents = vi.fn()
        const secondEvents = vi.fn()
        const firstDispose = vi.fn()
        const secondDispose = vi.fn()

        class EventStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false

            protected override init(): void {
                const events = this._store === firstStore ? firstEvents : secondEvents
                const dispose = this._store === firstStore ? firstDispose : secondDispose
                this.addEventSubscription(STORE.ACTION_BEFORE, events)
                this.onDispose(dispose)
            }
        }

        class ScopedPlugin extends StoreSubscriber<EventStore> {
            protected _name: string

            constructor(name: string, private readonly target: PiniaStore) {
                super(EventStore.customizeStore.bind(EventStore))
                this._name = name
            }

            public override invoke(context: PiniaPluginContext, options?: PluginOptions): boolean {
                return context.store === this.target && super.invoke(context, options)
            }
        }

        const plugin = new PluginOrchestrator([
            new ScopedPlugin('first-plugin', firstStore),
            new ScopedPlugin('second-plugin', secondStore)
        ])
        const app = createApp({})
        plugin.plugin({ app, pinia: firstPinia, store: firstStore, options: { actions: {}, storeOptions: {} } })
        plugin.plugin({ app, pinia: secondPinia, store: secondStore, options: { actions: {}, storeOptions: {} } })

        try {
            firstStore.run()
            expect.soft(firstEvents).toHaveBeenCalledTimes(1)
            expect.soft(secondEvents).not.toHaveBeenCalled()
            firstEvents.mockClear()
            secondEvents.mockClear()

            firstStore.$dispose()
            expect.soft(firstDispose).toHaveBeenCalledOnce()
            expect.soft(secondDispose).not.toHaveBeenCalled()

            secondStore.run()
            expect.soft(secondEvents).toHaveBeenCalledTimes(1)
            expect.soft(firstEvents).not.toHaveBeenCalled()
        } finally {
            secondStore.$dispose()
        }
    })

    it('receives action events registered by a Store and clears subscribers on disposal', () => {
        const pinia = createPinia()
        const store = defineStore('store-event-integration', {
            actions: {
                succeed(_value: string) { return 42 },
                fail(_value: string) { throw new Error('action failed') }
            }
        })(pinia)
        const before = vi.fn()
        const after = vi.fn()
        const onError = vi.fn()
        const secondBefore = vi.fn()

        class EventStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false

            protected override init(): void {
                this.addEventSubscription(STORE.ACTION_BEFORE, event => {
                    before(resolvePayload(event))
                })
                this.addEventSubscription(STORE.ACTION_BEFORE, event => {
                    secondBefore(resolvePayload(event))
                })
                this.addEventSubscription(STORE.ACTION_AFTER, event => {
                    after(resolvePayload(event))
                })
                this.addEventSubscription(STORE.ACTION_ON_ERROR, event => {
                    onError(resolvePayload(event))
                })
            }
        }

        class EventPlugin extends StoreSubscriber<EventStore> {
            protected _name = 'event-plugin'
            constructor() {
                super(EventStore.customizeStore.bind(EventStore))
            }
        }

        new PluginOrchestrator([new EventPlugin()]).plugin({
            app: createApp({}), pinia, store, options: { actions: {}, storeOptions: {} }
        })

        expect(store.succeed('success')).toBe(42)
        expect(() => store.fail('failure')).toThrow('action failed')
        expect(before).toHaveBeenCalledTimes(2)
        expect(secondBefore).toHaveBeenCalledTimes(2)
        const successKey = before.mock.calls[0]![0].invocationKey
        const failureKey = before.mock.calls[1]![0].invocationKey
        expect(typeof successKey).toBe('symbol')
        expect(typeof failureKey).toBe('symbol')
        expect(successKey).not.toBe(failureKey)
        expect(before.mock.calls.map(([payload]) => payload)).toEqual([
            { action: 'succeed', args: ['success'], invocationKey: successKey, actionId: 'store-event-integration#1', operation: { kind: 'store:action', action: 'succeed', sequence: 1 } },
            { action: 'fail', args: ['failure'], invocationKey: failureKey, actionId: 'store-event-integration#2', operation: { kind: 'store:action', action: 'fail', sequence: 2 } }
        ])
        expect(secondBefore.mock.calls).toEqual(before.mock.calls)
        expect(after).toHaveBeenCalledWith({ action: 'succeed', result: 42, invocationKey: successKey,
            actionId: 'store-event-integration#1', operation: { kind: 'store:action:after', action: 'succeed', sequence: 1 } })
        expect(onError).toHaveBeenCalledWith({
            action: 'fail',
            error: expect.objectContaining({ message: 'action failed' }),
            invocationKey: failureKey,
            actionId: 'store-event-integration#2',
            operation: { kind: 'store:action:onError', action: 'fail', sequence: 2 }
        })

        store.$dispose()
        store.succeed('after disposal')
        expect(before).toHaveBeenCalledTimes(2)
        expect(secondBefore).toHaveBeenCalledTimes(2)
        expect(after).toHaveBeenCalledOnce()
    })
})
