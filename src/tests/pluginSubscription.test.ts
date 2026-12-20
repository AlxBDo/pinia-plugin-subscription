import { describe, it, expect, beforeEach, vi } from 'vitest'
import type { PiniaPluginContext, Store } from 'pinia'
import type { PluginOrchestratorOptions } from '../types/plugin-orchestrator'
import type { StoreSubscriberInterface } from '../types/store-subscriber'
import PluginOrchestrator from '../orchestration/PluginOrchestrator'
import { createTestTracerRegistry, eventsForTracer } from './support/testTracer'
import type { TraceEvent } from '../../packages/devtools/src/types/core-trace'
import { getStoreInstanceScopedKey } from '../utils/store'
import { STORE } from '../dictionaries/plugin-subscription-event'
import StoreBase from '../enhanced-store/EnhancedStore'
import { createEventsRegistry } from '../factories/events-registry'

import type { Event } from '../types/events'
import type { PluginOptions } from '../types/plugin'
import type { EnhancedStoreOptions } from '../types/enhanced-store'

function createContext(store: Store, options: Partial<PiniaPluginContext['options']> = {}): PiniaPluginContext {
    return {
        store,
        options,
    } as unknown as PiniaPluginContext
}

function registerStoreEventSubscriptions(
    store: Store,
    pluginOptions: PluginOptions,
    subscriptions: Array<[string, (event: Event) => void]>
): void {
    class TestEventStore extends StoreBase {
        protected static override _requiredKeysValidation: false = false

        constructor(piniaStore: Store, options: EnhancedStoreOptions) {
            super(piniaStore, options)
            subscriptions.forEach(([eventName, consumer]) => this.addEventSubscription(eventName, consumer))
        }
    }

    TestEventStore.customizeStore(store, { storeOptions: {}, ...pluginOptions })
}

const traceRegistry = createTestTracerRegistry()
const { addListener, clearTraceListeners } = traceRegistry
const createTracer = traceRegistry.tracerHandler.createTracer
const tracerHandler = {
    closeGroup: traceRegistry.tracerHandler.closeGroup,
    createTracer,
    startGroup: traceRegistry.tracerHandler.startGroup,
}

function getPluginSubscription(
    subscribers: StoreSubscriberInterface[],
    options?: PluginOrchestratorOptions
) {
    return new PluginOrchestrator(subscribers, {
        ...(options ?? {}),
        eventsRegistry: eventsForTracer(tracerHandler),
    })
}



describe('PluginOrchestrator', () => {
    let pluginSub: PluginOrchestrator
    const errorHandler = vi.fn()

    beforeEach(() => {
        errorHandler.mockClear()
        clearTraceListeners()
        addListener({
            filter: event => event.level === 'error',
            handler: errorHandler
        })
        // Create a fresh instance before each test
        pluginSub = getPluginSubscription([])
    })

    it('invokes subscribers in ascending execution order with a default order of 9', () => {
        const invoked: string[] = []
        const subscribers: StoreSubscriberInterface[] = [
            { name: 'default-first', invoke: () => { invoked.push('default-first'); return true } },
            { name: 'default-second', invoke: () => { invoked.push('default-second'); return true } },
            { name: 'late', execution: { order: 20 }, invoke: () => { invoked.push('late'); return true } },
            { name: 'early', execution: { order: 0 }, invoke: () => { invoked.push('early'); return true } },
        ]
        const store = {
            $id: 'execution-order',
            $state: {},
            $patch: vi.fn(),
            $dispose: vi.fn(),
        } as unknown as Store

        getPluginSubscription(subscribers).plugin(createContext(store))

        expect(invoked).toEqual(['early', 'default-first', 'default-second', 'late'])
    })

    it('does not expose the removed debug configuration', () => {
        expect((pluginSub as any).debug).toBeUndefined()
        expect((pluginSub as any).console).toBeUndefined()
    })

    describe('trace group lifecycle', () => {
        function setup(callback: (params: any) => void) {
            const startGroup = vi.fn()
            const closeGroup = vi.fn()
            let fireAction!: (params: any) => void
            const store = {
                $id: 'cart',
                $state: {},
                $patch: vi.fn(),
                $dispose: vi.fn(),
                $onAction: vi.fn((handler: (params: any) => void) => { fireAction = handler })
            } as unknown as Store
            const sub = new PluginOrchestrator([{
                name: 'subscriber',
                invoke: vi.fn().mockReturnValue(true),
                storeOnActionSubscription: () => ({ store, callback })
            }], { eventsRegistry: eventsForTracer({ closeGroup, createTracer, startGroup }) })

            sub.plugin(createContext(store))
            const closedAfterPlugin = closeGroup.mock.calls.length

            return { closeGroup, closedAfterPlugin, fireAction, startGroup }
        }

        it('closes the action group when the action fails', () => {
            let failure!: (error: unknown) => void
            const { closeGroup, closedAfterPlugin, fireAction } = setup(({ after, onError }) => {
                after(() => { })
                onError(() => { })
            })

            fireAction({ name: 'act', args: [], after: vi.fn(), onError: (cb: typeof failure) => { failure = cb } })
            expect(closeGroup).toHaveBeenCalledTimes(closedAfterPlugin + 1)

            failure(new Error('action failed'))
            expect(closeGroup).toHaveBeenCalledTimes(closedAfterPlugin + 2)
        })

        it('closes the action group once when the action succeeds', () => {
            let success!: (result: unknown) => void
            const { closeGroup, closedAfterPlugin, fireAction } = setup(({ after }) => after(() => { }))

            fireAction({
                name: 'act',
                args: [],
                after: (cb: typeof success) => { success = cb },
                onError: vi.fn()
            })
            success(undefined)

            expect(closeGroup).toHaveBeenCalledTimes(closedAfterPlugin + 2)
        })

        it('closes the action group when a subscriber callback throws', () => {
            const { closeGroup, closedAfterPlugin, fireAction, startGroup } = setup(() => { throw new Error('boom') })
            const startedAfterPlugin = startGroup.mock.calls.length

            expect(() => fireAction({ name: 'act', args: [], after: vi.fn(), onError: vi.fn() })).not.toThrow()

            expect(startGroup).toHaveBeenCalledTimes(startedAfterPlugin + 1)
            expect(closeGroup).toHaveBeenCalledTimes(closedAfterPlugin + 1)
        })
    })

    describe('structured tracing', () => {
        function createTracedStore(): Store {
            return {
                $id: 'cart',
                $state: { count: 0 },
                $reset: vi.fn(),
                $patch: vi.fn(),
            } as unknown as Store
        }

        it('emits the plugin lifecycle trace scoped to the store id', () => {
            const events: TraceEvent[] = []
            addListener({ filter: () => true, handler: (event) => { events.push(event) } })
            pluginSub.subscribers = [{ name: 's', invoke: vi.fn().mockReturnValue(true), subscriptions: undefined }]

            pluginSub.plugin(createContext(createTracedStore()))

            const invoke = events.find(event => event.label?.endsWith(':context') || event.namespace?.endsWith(':context'))
            expect(invoke).toMatchObject({ scope: 'cart', source: 'pinia-plugin-subscription' })
        })

        it('supports filtering a single store at runtime', () => {
            const events: TraceEvent[] = []
            addListener({ filter: (event) => event.scope === 'other', handler: (event) => { events.push(event) } })
            pluginSub.subscribers = [{ name: 's', invoke: vi.fn().mockReturnValue(true), subscriptions: undefined }]

            pluginSub.plugin(createContext(createTracedStore()))

            expect(events).toHaveLength(0)
        })

        it('does not trace resets owned outside PluginOrchestrator', () => {
            const events: TraceEvent[] = []
            addListener({ filter: () => true, handler: (event) => { events.push(event) } })
            const store = createTracedStore()
            const reset = store.$reset

            pluginSub.subscribers = [{ name: 's', invoke: vi.fn().mockReturnValue(true) }]
            pluginSub.plugin(createContext(store))
            store.$reset()

            expect(store.$reset).toBe(reset)
            expect(reset).toHaveBeenCalledOnce()
            expect(events.some(event => event.label?.endsWith(':store:reset') || event.namespace?.endsWith(':store:reset'))).toBe(false)
        })

        it('reports subscriber failures as error events without throwing', () => {
            const events: TraceEvent[] = []
            addListener({ filter: () => true, handler: (event) => { events.push(event) } })
            pluginSub.subscribers = [{
                name: 's',
                invoke: vi.fn(() => { throw new Error('subscriber down') }),
                subscriptions: undefined
            }]

            expect(() => pluginSub.plugin(createContext(createTracedStore()))).not.toThrow()

            const failure = events.find(event => event.level === 'error')
            expect(failure).toBeDefined()
            expect(failure?.error).toBeInstanceOf(Error)
        })

        it('does not resolve group payloads when the tracer handler has no listeners', () => {
            const payload = vi.fn(() => ({ heavy: true }))
            const subscription = new PluginOrchestrator([], {
                eventsRegistry: createEventsRegistry()
            })

                ; (subscription as any)._operations.start({ kind: 'plugin' }, { $id: 'cart' }, payload)
                ; (subscription as any)._operations.end({ kind: 'plugin' }, { $id: 'cart' })

            expect(payload).not.toHaveBeenCalled()
        })
    })

    describe('subscribers setter', () => {
        it('should set subscribers array', () => {
            const mockSubscriber: StoreSubscriberInterface = {
                name: 'mock',
                invoke: vi.fn(),
                subscriptions: undefined,
            }
            const subscribers = [mockSubscriber]

            pluginSub.subscribers = subscribers

            expect((pluginSub as any)._subscribers).toEqual(subscribers)
        })

        it('should replace existing subscribers with new ones', () => {
            const subscriber1: StoreSubscriberInterface = { name: 'a', invoke: vi.fn(), subscriptions: undefined }
            const subscriber2: StoreSubscriberInterface = { name: 'b', invoke: vi.fn(), subscriptions: undefined }

            pluginSub.subscribers = [subscriber1]
            pluginSub.subscribers = [subscriber2]

            expect((pluginSub as any)._subscribers).toEqual([subscriber2])
            expect((pluginSub as any)._subscribers.length).toBe(1)
        })
    })

    describe('edge cases', () => {
        it('keeps subscriber and nested subscription delivery for other instances after disposal', () => {
            const invoke = vi.fn().mockReturnValue(true)
            const nestedInvoke = vi.fn().mockReturnValue(true)
            pluginSub.subscribers = [{
                name: 'root',
                invoke,
                subscriptions: { child: { subscription: { name: 'child', invoke: nestedInvoke } } }
            }]
            const makeStore = () => ({
                $id: 'same-id',
                $state: {},
                $patch: vi.fn(),
                $dispose: vi.fn()
            } as unknown as Store)
            const first = makeStore()
            const second = makeStore()

            pluginSub.plugin(createContext(first))
            pluginSub.plugin(createContext(second))
            expect(invoke).toHaveBeenCalledTimes(2)
            expect(nestedInvoke).toHaveBeenCalledTimes(2)

            first.$dispose()
            pluginSub.plugin(createContext(second))
            expect(invoke).toHaveBeenCalledTimes(2)
            expect(nestedInvoke).toHaveBeenCalledTimes(2)
            second.$dispose()
        })

        it('keeps deferred deliveries independent for instances with the same id', () => {
            const scheduled: Array<() => void> = []
            const invoke = vi.fn().mockReturnValue(true)
            const nestedInvoke = vi.fn().mockReturnValue(true)
            pluginSub = getPluginSubscription([{
                name: 'root',
                execution: { hydration: 'defer' },
                hydrationScheduler: run => scheduled.push(run),
                invoke,
                subscriptions: {
                    child: {
                        subscription: {
                            name: 'child',
                            execution: { hydration: 'defer' },
                            hydrationScheduler: run => scheduled.push(run),
                            invoke: nestedInvoke
                        }
                    }
                }
            }], {
                runtimeEnvironment: 'client'
            })
            const makeStore = () => ({
                $id: 'same-deferred-id',
                $state: {},
                $patch: vi.fn(),
                $dispose: vi.fn()
            } as unknown as Store)
            const first = makeStore()
            const second = makeStore()
            pluginSub.plugin(createContext(first))
            pluginSub.plugin(createContext(second))
            expect(scheduled).toHaveLength(2)

            scheduled[0]!()
            scheduled[1]!()
            expect(invoke).toHaveBeenCalledTimes(2)
            expect(scheduled).toHaveLength(4)

            first.$dispose()
            pluginSub.plugin(createContext(second))
            expect(scheduled).toHaveLength(4)
            scheduled[2]!()
            scheduled[3]!()
            expect(nestedInvoke).toHaveBeenCalledOnce()
            expect(nestedInvoke.mock.calls[0]![0].store).toBe(second)
            second.$dispose()
        })

        it('keeps action outcome callbacks separate during nested actions on same-id instances', () => {
            const listeners = new Map<Store, (params: any) => void>()
            const makeStore = () => {
                const store = {
                    $id: 'same-action-id',
                    $state: {},
                    $patch: vi.fn(),
                    $dispose: vi.fn(),
                    $onAction: vi.fn((callback: (params: any) => void) => {
                        listeners.set(store as unknown as Store, callback)
                    })
                }
                return store as unknown as Store
            }
            const first = makeStore()
            const second = makeStore()
            const firstAfter = vi.fn()
            const secondAfter = vi.fn()
            const afterFirst = vi.fn()
            const afterSecond = vi.fn()
            pluginSub.subscribers = [{
                name: 'actions',
                invoke: vi.fn().mockReturnValue(true),
                storeOnActionSubscription: ({ store }) => ({
                    store,
                    callback: ({ after }) => {
                        after(store === first ? firstAfter : secondAfter)
                        if (store === first) {
                            listeners.get(second)!({ name: 'run', args: [], after: afterSecond, onError: vi.fn() })
                        }
                    }
                })
            }]
            pluginSub.plugin(createContext(first))
            pluginSub.plugin(createContext(second))

            listeners.get(first)!({ name: 'run', args: [], after: afterFirst, onError: vi.fn() })
            expect(afterFirst).toHaveBeenCalledOnce()
            expect(afterSecond).toHaveBeenCalledOnce()
            afterFirst.mock.calls[0]![0]('first')
            afterSecond.mock.calls[0]![0]('second')
            expect(firstAfter).toHaveBeenCalledExactlyOnceWith('first')
            expect(secondAfter).toHaveBeenCalledExactlyOnceWith('second')
            first.$dispose()
            second.$dispose()
        })

        it('keeps subscriber delivery and cleanup keys distinct when names and store ids contain separators', () => {
            const firstInvoke = vi.fn().mockReturnValue(true)
            const secondInvoke = vi.fn().mockReturnValue(true)
            pluginSub.subscribers = [
                { name: 'x-y', invoke: firstInvoke },
                { name: 'x', invoke: secondInvoke }
            ]

            const makeStore = (id: string) => ({
                $id: id,
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn()
            } as unknown as Store)
            const firstStore = makeStore('z')
            const secondStore = makeStore('y-z')

            pluginSub.plugin(createContext(firstStore))
            pluginSub.plugin(createContext(secondStore))

            expect(firstInvoke).toHaveBeenCalledTimes(2)
            expect(secondInvoke).toHaveBeenCalledTimes(2)

            firstStore.$dispose!()
            expect((pluginSub as any)._deliverer.isSubscriberDelivered(
                secondStore,
                getStoreInstanceScopedKey('x', secondStore)
            )).toBe(true)
            pluginSub.plugin(createContext(secondStore))
            expect(secondInvoke).toHaveBeenCalledTimes(2)
        })

        it('should allow a new store instance with the same $id after dispose', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'recreated-store',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const firstStore = {
                $id: 'same-id',
                $state: { count: 1 },
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn(),
            } as unknown as Store

            pluginSub.plugin(createContext(firstStore))
            firstStore.$dispose!()

            const secondStore = {
                $id: 'same-id',
                $state: { count: 2 },
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn(),
            } as unknown as Store

            pluginSub.plugin(createContext(secondStore))

            expect(subscriber.invoke).toHaveBeenCalledTimes(2)
        })

        it('should ignore hydrate and afterHydration errors without breaking store registration', async () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'hydration-errors',
                invoke: vi.fn().mockReturnValue(true),
                hydrate: vi.fn(() => {
                    throw new Error('hydrate failure')
                }),
                afterHydration: vi.fn(() => {
                    throw new Error('afterHydration failure')
                }),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const mockContext = createContext({
                $id: 'hydrate-errors',
                $state: { count: 0 },
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store)

            expect(() => pluginSub.plugin(mockContext)).not.toThrow()
            await Promise.resolve()
            expect(subscriber.invoke).toHaveBeenCalledWith(mockContext, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
        })
    })

    describe('plugin method', () => {
        it('should return early if there are no subscribers', () => {
            const mockContext = createContext({ $state: {} } as Store)

            expect(() => {
                pluginSub.plugin(mockContext)
            }).not.toThrow()
        })

        it('should invoke all subscribers with the correct context', () => {
            const subscriber1: StoreSubscriberInterface = { name: 'a', invoke: vi.fn().mockReturnValue(true), subscriptions: undefined }
            const subscriber2: StoreSubscriberInterface = { name: 'b', invoke: vi.fn().mockReturnValue(true), subscriptions: undefined }

            pluginSub = getPluginSubscription([subscriber1, subscriber2])

            const mockContext = createContext({
                $state: { count: 0 },
                $reset: vi.fn(),
                $patch: vi.fn(),
            } as unknown as Store)

            pluginSub.plugin(mockContext)

            expect(subscriber1.invoke).toHaveBeenCalledWith(mockContext, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
            expect(subscriber2.invoke).toHaveBeenCalledWith(mockContext, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
            expect(subscriber1.invoke.mock.calls[0][1].eventsRegistry).toBe(subscriber2.invoke.mock.calls[0][1].eventsRegistry)
        })

        it('should skip client-only subscribers while running on the server', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'client-only',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }

            pluginSub = getPluginSubscription([subscriber], {
                runtimeEnvironment: 'server',
                subscriberExecution: {
                    'client-only': {
                        environment: 'client'
                    }
                }
            })

            const mockContext = createContext({
                $id: 'server-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store)

            pluginSub.plugin(mockContext)

            expect(subscriber.invoke).not.toHaveBeenCalled()
        })

        it('should defer subscriber execution until the hydration scheduler runs on the client', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'deferred',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
                hydrationScheduler: (callback) => {
                    scheduledCallbacks.push(callback)
                },
            }
            const scheduledCallbacks: Array<() => void> = []

            pluginSub = getPluginSubscription([subscriber], {
                runtimeEnvironment: 'client',
                subscriberExecution: {
                    deferred: {
                        hydration: 'defer'
                    }
                }
            })

            const mockContext = createContext({
                $id: 'client-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store)

            pluginSub.plugin(mockContext)

            expect(subscriber.invoke).not.toHaveBeenCalled()
            expect(scheduledCallbacks).toHaveLength(1)

            scheduledCallbacks[0]!()

            expect(subscriber.invoke).toHaveBeenCalledWith(mockContext, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
        })

        it('should wrap a deferred subscriber execution in its own trace group', () => {
            const order: string[] = []
            const startGroup = vi.fn(() => order.push('start'))
            const closeGroup = vi.fn(() => order.push('close'))
            const scheduled: Array<() => void> = []
            const subscriber: StoreSubscriberInterface = {
                name: 'deferred',
                hydrationScheduler: (callback) => { scheduled.push(callback) },
                invoke: vi.fn(() => { order.push('invoke'); return true }),
                subscriptions: undefined,
            }

            pluginSub = new PluginOrchestrator([subscriber], {
                runtimeEnvironment: 'client',
                subscriberExecution: { deferred: { hydration: 'defer' } },
                eventsRegistry: eventsForTracer({ closeGroup, createTracer, startGroup })
            })

            pluginSub.plugin(createContext({
                $id: 'client-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store))
            order.length = 0

            scheduled[0]!()

            expect(order).toEqual(['start', 'invoke', 'close'])
            expect(startGroup).toHaveBeenLastCalledWith(expect.objectContaining({ scope: 'client-store' }))
        })

        it('should keep the deferred trace group open until async hydration settles', async () => {
            const order: string[] = []
            const scheduled: Array<() => void> = []
            let release!: () => void
            const subscriber: StoreSubscriberInterface = {
                name: 'deferred-async',
                hydrationScheduler: (callback) => { scheduled.push(callback) },
                invoke: vi.fn(() => true),
                hydrate: () => new Promise<void>(resolve => {
                    release = () => { order.push('hydrated'); resolve() }
                }),
                subscriptions: undefined,
            }

            pluginSub = new PluginOrchestrator([subscriber], {
                runtimeEnvironment: 'client',
                subscriberExecution: { 'deferred-async': { hydration: 'defer' } },
                eventsRegistry: eventsForTracer({
                    closeGroup: vi.fn(() => order.push('close')),
                    createTracer,
                    startGroup: vi.fn(() => order.push('start'))
                })
            })

            pluginSub.plugin(createContext({
                $id: 'client-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store))
            order.length = 0

            scheduled[0]!()
            expect(order).toEqual(['start'])

            release()
            await new Promise(resolve => setTimeout(resolve, 0))

            expect(order).toEqual(['start', 'hydrated', 'close'])
        })

        it('should close the deferred trace group after the timeout when hydration never settles', () => {
            vi.useFakeTimers()
            try {
                const order: string[] = []
                const scheduled: Array<() => void> = []
                const subscriber: StoreSubscriberInterface = {
                    name: 'stuck',
                    hydrationScheduler: (callback) => { scheduled.push(callback) },
                    invoke: vi.fn(() => true),
                    hydrate: () => new Promise<void>(() => { }),
                    subscriptions: undefined,
                }
                const tracer = createTracer('stuck')
                const errorSpy = vi.spyOn(tracer, 'error').mockImplementation(() => { })
                const customTracer = vi.fn(() => tracer) as unknown as typeof createTracer

                const sub = new PluginOrchestrator([subscriber], {
                    runtimeEnvironment: 'client',
                    deferredOperationTimeout: 100,
                    subscriberExecution: { stuck: { hydration: 'defer' } },
                    eventsRegistry: eventsForTracer({
                        closeGroup: vi.fn(() => order.push('close')),
                        createTracer: customTracer,
                        startGroup: vi.fn(() => order.push('start'))
                    })
                })

                sub.plugin(createContext({
                    $id: 'client-store',
                    $state: {},
                    $patch: vi.fn(),
                    $reset: vi.fn(),
                } as unknown as Store))
                order.length = 0

                scheduled[0]!()
                vi.advanceTimersByTime(99)
                expect(order).toEqual(['start'])

                vi.advanceTimersByTime(1)
                expect(order).toEqual(['start', 'close'])
                expect(errorSpy).toHaveBeenCalledWith(
                    expect.stringContaining('subscriber:deferred:timeout'),
                    expect.any(String),
                    expect.any(Error),
                    undefined,
                    'client-store'
                )
            } finally {
                vi.useRealTimers()
            }
        })

        it('should scope deferred action callbacks to their stores across disposal and recreation', () => {
            const scheduled: Array<() => void> = []
            const actionCallbacks = new Map<Store, (params: any) => void>()
            const received: Array<{ store: Store, name: string, result?: unknown, error?: unknown }> = []
            const subscriber: StoreSubscriberInterface = {
                name: 'actions',
                execution: { hydration: 'defer' },
                hydrationScheduler: run => { scheduled.push(run) },
                invoke: vi.fn().mockReturnValue(true),
                storeOnActionSubscription: ({ store }: PiniaPluginContext) => ({
                    store,
                    callback: ({ name, after, onError }) => {
                        received.push({ store, name })
                        after(result => received.push({ store, name, result }))
                        onError?.(error => received.push({ store, name, error }))
                    }
                })
            }
            const actionListener: StoreSubscriberInterface = {
                name: 'action-listener',
                invoke: vi.fn().mockReturnValue(true),
                storeOnActionSubscription: ({ store }) => ({ store, callback: () => { } })
            }
            pluginSub = getPluginSubscription([actionListener, subscriber], {
                runtimeEnvironment: 'client'
            })
            const makeStore = (id: string): Store => {
                const store = {
                    $id: id,
                    $state: {},
                    $patch: vi.fn(),
                    $dispose: vi.fn(),
                    $onAction: vi.fn((callback: (params: any) => void) => {
                        actionCallbacks.set(store as unknown as Store, callback)
                    })
                }
                return store as unknown as Store
            }
            const storeA = makeStore('a')
            const storeB = makeStore('b')
            pluginSub.plugin(createContext(storeA))
            pluginSub.plugin(createContext(storeB))
            expect(storeA.$onAction).toHaveBeenCalledTimes(1)
            expect(storeB.$onAction).toHaveBeenCalledTimes(1)
            scheduled[1]!()
            scheduled[0]!()
            expect(storeA.$onAction).toHaveBeenCalledTimes(1)
            expect(storeB.$onAction).toHaveBeenCalledTimes(1)

            const fire = (store: Store, name: string) => {
                const after = vi.fn()
                const onError = vi.fn()
                actionCallbacks.get(store)!({ name, args: [], after, onError })
                after.mock.calls[0]?.[0]('done')
                onError.mock.calls[0]?.[0]('failed')
            }
            fire(storeA, 'first')
            fire(storeB, 'second')
            expect(received).toEqual([
                { store: storeA, name: 'first' },
                { store: storeA, name: 'first', result: 'done' },
                { store: storeA, name: 'first', error: 'failed' },
                { store: storeB, name: 'second' },
                { store: storeB, name: 'second', result: 'done' },
                { store: storeB, name: 'second', error: 'failed' }
            ])

            storeA.$dispose!()
            const recreated = makeStore('a')
            pluginSub.plugin(createContext(recreated))
            scheduled[2]!()
            fire(recreated, 'again')
            expect(received.slice(-3).map(event => event.store)).toEqual([recreated, recreated, recreated])
            expect(recreated.$onAction).toHaveBeenCalledTimes(1)
        })

        it('should deliver immediate and deferred action callbacks once each on the same store', () => {
            const scheduled: Array<() => void> = []
            const immediate = vi.fn()
            const deferred = vi.fn()
            let fireAction: ((params: any) => void) | undefined
            const store = {
                $id: 'mixed',
                $state: {},
                $patch: vi.fn(),
                $dispose: vi.fn(),
                $onAction: vi.fn((callback: (params: any) => void) => { fireAction = callback })
            } as unknown as Store
            pluginSub = getPluginSubscription([
                {
                    name: 'immediate',
                    invoke: vi.fn().mockReturnValue(true),
                    storeOnActionSubscription: () => ({ store, callback: immediate })
                },
                {
                    name: 'deferred',
                    execution: { hydration: 'defer' },
                    hydrationScheduler: run => { scheduled.push(run) },
                    invoke: vi.fn().mockReturnValue(true),
                    storeOnActionSubscription: () => ({ store, callback: deferred })
                }
            ], {
                runtimeEnvironment: 'client'
            })

            pluginSub.plugin(createContext(store))
            fireAction!({ name: 'before', args: [], after: vi.fn(), onError: vi.fn() })
            expect(immediate).toHaveBeenCalledOnce()
            expect(deferred).not.toHaveBeenCalled()
            scheduled[0]!()
            fireAction!({ name: 'after', args: [], after: vi.fn(), onError: vi.fn() })
            expect(immediate).toHaveBeenCalledTimes(2)
            expect(deferred).toHaveBeenCalledOnce()
            expect(store.$onAction).toHaveBeenCalledOnce()
        })

        it('should ignore a deferred subscriber queued before its store is disposed and recreated', () => {
            const scheduled: Array<() => void> = []
            const subscriber: StoreSubscriberInterface = {
                name: 'deferred',
                execution: { hydration: 'defer' },
                hydrationScheduler: run => { scheduled.push(run) },
                invoke: vi.fn().mockReturnValue(true)
            }
            pluginSub = getPluginSubscription([subscriber], {
                runtimeEnvironment: 'client'
            })
            const makeStore = () => ({
                $id: 'reused',
                $state: {},
                $patch: vi.fn(),
                $dispose: vi.fn()
            } as unknown as Store)
            const oldStore = makeStore()
            pluginSub.plugin(createContext(oldStore))
            oldStore.$dispose!()
            const newStore = makeStore()
            pluginSub.plugin(createContext(newStore))

            scheduled[0]!()
            expect(subscriber.invoke).not.toHaveBeenCalled()
            scheduled[1]!()
            expect(subscriber.invoke).toHaveBeenCalledOnce()
            expect((subscriber.invoke as ReturnType<typeof vi.fn>).mock.calls[0]![0].store).toBe(newStore)
        })

        it('should handle errors gracefully', () => {
            const errorSubscriber: StoreSubscriberInterface = {
                name: 'err',
                invoke: vi.fn(() => {
                    throw new Error('Test error')
                }),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [errorSubscriber]

            const mockContext = createContext({
                $state: {},
            } as Store)

            expect(() => {
                pluginSub.plugin(mockContext)
            }).not.toThrow()
        })
    })

    describe('subscriptions management', () => {
        beforeEach(() => {
            ; (pluginSub as any)._subscriptions = []
        })

        it('subscriptions getter handles undefined gracefully', () => {
            ; (pluginSub as any)._subscriptions = []
            expect(pluginSub.subscriptions).toBeUndefined()
        })

        it('subscriptions getter should return added subscriptions', () => {
            const subs = { myPlugin: { subscription: { invoke: vi.fn(), name: 'c' } } }
                ; (pluginSub as any)._subscriptions = [subs]

            const got = pluginSub.subscriptions
            expect(got).toBeDefined()
            expect(got).toEqual([subs])
        })

        it('should find subscriptions by plugin name', () => {
            const subs1 = { foo: { subscription: { invoke: vi.fn(), name: 's' } } }
            const subs2 = { bar: { subscription: { invoke: vi.fn(), name: 's2' } } }

                ; (pluginSub as any)._subscriptions = [subs1, subs2]

            const found = pluginSub.subscriptions?.filter(s => Object.prototype.hasOwnProperty.call(s, 'foo'))
            expect(found).toBeDefined()
            expect(found!.length).toBe(1)
            expect(found![0]).toBe(subs1)
        })

        it('subscriptionDelivery should invoke subscribers for stores returned by subscriptions and wire native subscriptions', () => {
            const subscriber: any = {
                name: 'foo',
                invoke: vi.fn().mockReturnValue(true),
            }

            const mutationCb = vi.fn()
            const onActionCb = vi.fn()

            const baseStore: any = {
                $state: {},
                $id: 'base',
                $patch: vi.fn(),
                $reset: vi.fn(),
                $subscribe: (cb: Function) => cb({ type: 'mut' }),
                $onAction: (cb: Function) => cb({ after: vi.fn(), args: [], name: 'test', onError: vi.fn() })
            }

            // Provide native subscriptions on the subscriber
            subscriber.storeMutationSubscription = () => ({ store: baseStore, callback: mutationCb })
            subscriber.storeOnActionSubscription = () => ({ store: baseStore, callback: onActionCb })

            // Also provide plugin-level subscriptions to invoke
            const pluginSubs = {
                foo: { subscription: { invoke: vi.fn(), name: 'plug' } }
            }

            subscriber.subscriptions = pluginSubs

            pluginSub.subscribers = [subscriber]

            // run plugin which will call subscriptionDelivery and wire native subs
            pluginSub.plugin({ store: baseStore, options: {} } as any)

            // initial invoke should have been called
            expect(subscriber.invoke).toHaveBeenCalled()

            // plugin subscription invoke should have been called
            expect(pluginSubs.foo.subscription.invoke).toHaveBeenCalled()

            // mutation and action callbacks should have been called by the fake stores
            expect(mutationCb).toHaveBeenCalled()
            expect(onActionCb).toHaveBeenCalled()
        })

        it('should register a single $subscribe per store for multiple subscribers and isolate callback errors', () => {
            let mutationHandler: Function = () => { }
            const unsubscribe = vi.fn()
            const store: any = {
                $id: 'multi-mut',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $subscribe: vi.fn((cb: Function) => { mutationHandler = cb; return unsubscribe })
            }
            const failing = vi.fn(() => { throw new Error('boom') })
            const healthy = vi.fn()

            pluginSub.subscribers = [
                { name: 'a', invoke: () => true, storeMutationSubscription: () => ({ store, callback: failing }) } as any,
                { name: 'b', invoke: () => true, storeMutationSubscription: () => ({ store, callback: healthy }) } as any
            ]
            pluginSub.plugin({ store, options: {} } as any)

            expect(store.$subscribe).toHaveBeenCalledTimes(1)

            expect(() => mutationHandler({ type: 'direct' })).not.toThrow()
            expect(failing).toHaveBeenCalledTimes(1)
            expect(healthy).toHaveBeenCalledTimes(1)

            store.$dispose?.()
        })

        it('should unsubscribe the mutation hook when the store is disposed', () => {
            const unsubscribe = vi.fn()
            const store: any = {
                $id: 'dispose-mut',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn(),
                $subscribe: vi.fn(() => unsubscribe)
            }

            pluginSub.subscribers = [
                { name: 'a', invoke: () => true, storeMutationSubscription: () => ({ store, callback: vi.fn() }) } as any
            ]
            pluginSub.plugin({ store, options: {} } as any)
            store.$dispose()

            expect(unsubscribe).toHaveBeenCalledTimes(1)
        })

        it('subscriptionDelivery should invoke subscription for each provided store and merge options correctly', () => {
            const subscriber: any = {
                name: 'foo',
                invoke: vi.fn().mockReturnValue(true),
            }

            const pluginSubscriptionInvoke = vi.fn()

            const extraStore1: any = {
                $id: 's1',
                storeOptions: { per: 's1', key: 'store' }
            }

            const extraStore2: any = {
                $id: 's2'
            }

            const pluginSubs = {
                foo: {
                    subscription: { invoke: pluginSubscriptionInvoke, name: 'plug' },
                    subscriptionOptions: { subOnly: true, key: 'sub' },
                    stores: [extraStore1, extraStore2]
                }
            }

            subscriber.subscriptions = pluginSubs

            pluginSub.subscribers = [subscriber]

            const baseStore: any = { $state: {}, $id: 'base', $patch: vi.fn(), $reset: vi.fn() }

            const baseOptions = { key: 'base', baseOnly: true }

            // run plugin which will call subscriptionDelivery for plugin-level and each store
            pluginSub.plugin({ store: baseStore, options: baseOptions } as any)

            expect(pluginSubscriptionInvoke).toHaveBeenCalledTimes(3)

            const calls = pluginSubscriptionInvoke.mock.calls

            // first call: plugin-level invoke with merged options (subscriptionOptions override base)
            expect(calls[0]![0].store).toBe(baseStore)
            expect(calls[0]![0].options).toEqual(expect.objectContaining({
                key: 'base',
                baseOnly: true,
                storeOptions: { key: 'sub', subOnly: true }
            }))

            // second call: per-store invoke, storeOptions override subscriptionOptions and base
            expect(calls[1]![0].store).toBe(extraStore1)
            expect(calls[1]![0].options).toEqual(expect.objectContaining({
                key: 'store',
                baseOnly: true,
                storeOptions: { key: 'sub', subOnly: true },
                per: 's1'
            }))

            // third call: per-store invoke without storeOptions
            expect(calls[2]![0].store).toBe(extraStore2)
            expect(calls[2]![0].options).toEqual(expect.objectContaining({
                "baseOnly": true,
                "key": "base",
                "storeOptions": {
                    "key": "sub",
                    "subOnly": true,
                },
            }))
        })

        it('should defer nested subscription delivery until hydration scheduler runs on the client', () => {
            const nestedInvoke = vi.fn()
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: {
                    child: {
                        subscription: {
                            name: 'child',
                            execution: { hydration: 'defer' },
                            hydrationScheduler: (callback) => {
                                scheduledCallbacks.push(callback)
                            },
                            invoke: nestedInvoke
                        }
                    }
                }
            }
            const scheduledCallbacks: Array<() => void> = []

            pluginSub = getPluginSubscription([subscriber], {
                runtimeEnvironment: 'client'
            })

            const baseStore: any = {
                $id: 'deferred-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn()
            }

            pluginSub.plugin({ store: baseStore, options: {} } as any)

            expect(subscriber.invoke).toHaveBeenCalledOnce()
            expect(nestedInvoke).not.toHaveBeenCalled()
            expect(scheduledCallbacks).toHaveLength(1)

            scheduledCallbacks[0]!()

            expect(nestedInvoke).toHaveBeenCalledWith(
                { store: baseStore, options: { storeOptions: {} } },
                { eventsRegistry: expect.objectContaining({ emitter: expect.any(Object) }) }
            )
        })

        it('should call afterHydration only after hydrate resolves', async () => {
            const order: string[] = []
            const subscriber: StoreSubscriberInterface = {
                name: 'async-hydration',
                invoke: vi.fn().mockReturnValue(true),
                hydrate: vi.fn().mockImplementation(async () => {
                    order.push('hydrate')
                }),
                afterHydration: vi.fn().mockImplementation(() => {
                    order.push('afterHydration')
                }),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'hydrate-store',
                $state: { count: 0 },
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)
            await Promise.resolve()
            await Promise.resolve()

            expect(order).toEqual(['hydrate', 'afterHydration'])
        })

        it('should clear delivered tracking when a store is disposed', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'dispose-tracker',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'tracked-store',
                $state: { count: 0 },
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            const subscriberKey = getStoreInstanceScopedKey('dispose-tracker', mockStore)
            expect((pluginSub as any)._deliverer.isSubscriberDelivered(mockStore, subscriberKey)).toBe(true)

            mockStore.$dispose = vi.fn(() => {
                ; (pluginSub as any)._registry.clearStore(mockStore)
                    ; (pluginSub as any)._deliverer.clearStore(mockStore)
            })
            mockStore.$dispose()

            expect((pluginSub as any)._deliverer.isSubscriberDelivered(mockStore, subscriberKey)).toBe(false)
        })
    })

    describe('store reset ownership', () => {
        it('does not rewrite $reset without a reset-owning subscriber', () => {
            const reset = vi.fn()
            const store = {
                $id: 'reset-unowned',
                $state: { count: 0 },
                $patch: vi.fn(),
                $reset: reset,
            } as unknown as Store
            pluginSub.subscribers = [{ name: 'generic', invoke: vi.fn().mockReturnValue(true) }]

            pluginSub.plugin(createContext(store))

            expect(store.$reset).toBe(reset)
            store.$reset()
            expect(reset).toHaveBeenCalledOnce()
            expect(store.$patch).not.toHaveBeenCalled()
        })
    })

    describe('integration tests', () => {
        it('should handle complete plugin lifecycle', () => {
            const reset = vi.fn()
            const subscriber1: StoreSubscriberInterface = {
                name: 'a',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }
            const subscriber2: StoreSubscriberInterface = {
                name: 'b',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber1, subscriber2]

            const mockStore = {
                $state: { count: 0, data: 'test' },
                $reset: reset,
                $patch: vi.fn(),
            } as unknown as Store

            const mockContext = createContext(mockStore)

            // Initialize plugin
            pluginSub.plugin(mockContext)

            expect(subscriber1.invoke).toHaveBeenCalled()
            expect(subscriber2.invoke).toHaveBeenCalled()

            // Reset behavior remains owned by the store or another plugin.
            mockStore.$reset!()

            expect(reset).toHaveBeenCalledOnce()
            expect(mockStore.$patch).not.toHaveBeenCalled()
        })

        it('should handle multiple stores with different states', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'multi',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const store1 = {
                $id: 'store1',
                $state: { count: 0 },
                $reset: vi.fn(),
                $patch: vi.fn(),
            } as unknown as Store

            const store2 = {
                $id: 'store2',
                $state: { name: 'test' },
                $reset: vi.fn(),
                $patch: vi.fn(),
            } as unknown as Store

            const context1 = createContext(store1)

            const context2 = createContext(store2)

            pluginSub.plugin(context1)
            pluginSub.plugin(context2)

            expect(subscriber.invoke).toHaveBeenCalledTimes(2)
            expect(subscriber.invoke).toHaveBeenNthCalledWith(1, context1, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
            expect(subscriber.invoke).toHaveBeenNthCalledWith(2, context2, expect.objectContaining({
                eventsRegistry: expect.objectContaining({
                    createSubscriber: expect.any(Function),
                    emitter: expect.any(Object)
                })
            }))
            expect(subscriber.invoke.mock.calls[0][1].eventsRegistry).toBe(subscriber.invoke.mock.calls[1][1].eventsRegistry)
        })
    })

    describe('subscriptionDelivery coverage', () => {
        it('should skip nested subscriptions restricted to another environment', () => {
            const nestedInvoke = vi.fn()
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: {
                    child: {
                        subscription: {
                            name: 'child',
                            execution: { environment: 'server' },
                            invoke: nestedInvoke
                        }
                    }
                }
            }

            pluginSub = getPluginSubscription([subscriber], { runtimeEnvironment: 'client' })

            const mockStore = {
                $id: 'env-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(subscriber.invoke).toHaveBeenCalledOnce()
            expect(nestedInvoke).not.toHaveBeenCalled()
        })

        it('should deliver a nested subscription only once for the same store', () => {
            const nestedInvoke = vi.fn()
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: {
                    child: {
                        subscription: { name: 'child', invoke: nestedInvoke }
                    }
                }
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'dedup-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(nestedInvoke).toHaveBeenCalledTimes(1)
                ; (pluginSub as any)._deliverer.subscriptionDelivery(
                    { store: mockStore, options: {} },
                    subscriber.subscriptions
                )

            expect(nestedInvoke).toHaveBeenCalledTimes(1)
        })

        it('should catch nested subscription errors without breaking delivery', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: {
                    child: {
                        subscription: {
                            name: 'child',
                            invoke: vi.fn(() => { throw new Error('subscription failure') })
                        }
                    }
                }
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'failing-sub-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            expect(() => pluginSub.plugin({ store: mockStore, options: {} } as any)).not.toThrow()
            expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ level: 'error', namespace: expect.stringContaining('subscription:delivery') }))
        })

        it('should invoke a nested subscription for each store when stores is a single-item array', () => {
            const nestedInvoke = vi.fn()
            const rootInvoke = vi.fn().mockReturnValue(true)
            const extraStore = { $id: 'extra', storeOptions: { scoped: true } } as unknown as Store
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: rootInvoke,
                subscriptions: {
                    child: {
                        subscription: { name: 'child', invoke: nestedInvoke },
                        stores: [extraStore]
                    }
                }
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'multi-target-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(nestedInvoke).toHaveBeenCalledTimes(2)
            expect(nestedInvoke.mock.calls[1]![0].store).toBe(extraStore)
            expect(nestedInvoke.mock.calls[0]![1].eventsRegistry).toBe(nestedInvoke.mock.calls[1]![1].eventsRegistry)
            expect(nestedInvoke.mock.calls[0]![1].eventsRegistry).toBe(rootInvoke.mock.calls[0]![1].eventsRegistry)
        })

        it('should deliver a deferred nested subscription through a subscriber-level hydration scheduler', () => {
            const nestedInvoke = vi.fn()
            const scheduledCallbacks: Array<() => void> = []
            const subscriberScheduler = vi.fn((callback: () => void) => { scheduledCallbacks.push(callback) })
            const subscriber: StoreSubscriberInterface = {
                name: 'root',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: {
                    child: {
                        subscription: {
                            name: 'child',
                            hydrationScheduler: subscriberScheduler,
                            execution: { hydration: 'defer' },
                            invoke: nestedInvoke
                        }
                    }
                }
            }

            pluginSub = getPluginSubscription([subscriber], { runtimeEnvironment: 'client' })

            const mockStore = {
                $id: 'subscriber-scheduler-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(nestedInvoke).not.toHaveBeenCalled()
            expect(subscriberScheduler).toHaveBeenCalledTimes(1)
            const subscriptionKey = getStoreInstanceScopedKey('child', mockStore)
            expect((pluginSub as any)._deliverer.isSubscriptionScheduled(mockStore, subscriptionKey)).toBe(true)

            scheduledCallbacks[0]!()

            expect(nestedInvoke).toHaveBeenCalledTimes(1)
            expect((pluginSub as any)._deliverer.isSubscriptionScheduled(mockStore, subscriptionKey)).toBe(false)
        })
    })

    describe('executeStoreOnActionSubscription coverage', () => {
        it('registers the Pinia action hook after every immediate subscriber has registered its callbacks', () => {
            const order: string[] = []
            let onActionCallback!: (params: any) => void
            const store = {
                $id: 'registration-order',
                $state: {},
                $patch: vi.fn(),
                $onAction: vi.fn((callback: (params: any) => void) => {
                    order.push('install')
                    onActionCallback = callback
                })
            } as unknown as Store
            const received: string[] = []
            const subscribers: StoreSubscriberInterface[] = ['first', 'second'].map(name => ({
                name,
                invoke: () => { order.push(`invoke:${name}`); return true },
                storeOnActionSubscription: () => {
                    order.push(`subscribe:${name}`)
                    return { store, callback: () => { received.push(name) } }
                }
            }))

            pluginSub.subscribers = subscribers
            pluginSub.plugin(createContext(store))

            expect(order).toEqual(['invoke:first', 'subscribe:first', 'invoke:second', 'subscribe:second', 'install'])
            expect(store.$onAction).toHaveBeenCalledOnce()
            onActionCallback({ name: 'run', args: [], after: vi.fn(), onError: vi.fn() })
            expect(received).toEqual(['first', 'second'])
        })

        it('installs the action hook at the end of plugin initialization for deferred-only subscribers', () => {
            const scheduled: Array<() => void> = []
            let onActionCallback!: (params: any) => void
            const store = {
                $id: 'deferred-registration',
                $state: {},
                $patch: vi.fn(),
                $onAction: vi.fn((callback: (params: any) => void) => { onActionCallback = callback })
            } as unknown as Store
            const callback = vi.fn()
            const subscriber: StoreSubscriberInterface = {
                name: 'deferred-action',
                execution: { hydration: 'defer' },
                hydrationScheduler: run => { scheduled.push(run) },
                invoke: () => true,
                storeOnActionSubscription: () => ({ store, callback })
            }
            pluginSub = getPluginSubscription([subscriber], {
                runtimeEnvironment: 'client'
            })

            pluginSub.plugin(createContext(store))
            expect(store.$onAction).toHaveBeenCalledOnce()
            onActionCallback({ name: 'before', args: [], after: vi.fn(), onError: vi.fn() })
            expect(callback).not.toHaveBeenCalled()
            scheduled[0]!()
            expect(store.$onAction).toHaveBeenCalledOnce()
            onActionCallback({ name: 'after', args: [], after: vi.fn(), onError: vi.fn() })
            expect(callback).toHaveBeenCalledOnce()
        })

        it('waits for all immediate subscribers when a deferred scheduler executes synchronously', () => {
            const order: string[] = []
            const store = {
                $id: 'synchronous-scheduler',
                $state: {},
                $patch: vi.fn(),
                $onAction: vi.fn(() => { order.push('install') })
            } as unknown as Store
            const deferred: StoreSubscriberInterface = {
                name: 'deferred',
                execution: { hydration: 'defer', order: 0 },
                hydrationScheduler: run => run(),
                invoke: () => { order.push('deferred'); return true },
                storeOnActionSubscription: () => ({ store, callback: () => { } })
            }
            const immediate: StoreSubscriberInterface = {
                name: 'immediate',
                invoke: () => { order.push('immediate'); return true },
                storeOnActionSubscription: () => ({ store, callback: () => { } })
            }
            pluginSub = getPluginSubscription([deferred, immediate], {
                runtimeEnvironment: 'client'
            })

            pluginSub.plugin(createContext(store))
            expect(order).toEqual(['deferred', 'immediate', 'install'])
            expect(store.$onAction).toHaveBeenCalledOnce()
        })

        it.each([false, true])('registers a single Pinia callback per outcome with event listeners (action subscriber: %s)', (withActionSubscriber) => {
            let onActionCallback!: (params: any) => void
            const store = {
                $id: 'event-action-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $onAction: vi.fn((callback: (params: any) => void) => { onActionCallback = callback })
            } as unknown as Store
            const events: unknown[] = []
            const afterCallback = vi.fn()
            const errorCallback = vi.fn()
            const eventSubscriber: StoreSubscriberInterface = {
                name: 'events',
                invoke({ store }, options) {
                    if (!options) throw new Error('Missing plugin options')
                    if (!options.eventsRegistry) throw new Error('Missing events registry')
                    registerStoreEventSubscriptions(store, options, [
                        [STORE.ACTION_BEFORE, event => {
                            events.push(event.payload?.())
                        }],
                        [STORE.ACTION_AFTER, event => {
                            events.push(event.payload?.())
                        }],
                        [STORE.ACTION_ON_ERROR, event => {
                            events.push(event.payload?.())
                        }]
                    ])
                    return true
                }
            }
            const actionSubscriber: StoreSubscriberInterface = {
                name: 'action',
                invoke: () => true,
                storeOnActionSubscription: () => ({
                    store,
                    callback: ({ after, onError }) => {
                        after(afterCallback)
                        onError(errorCallback)
                    }
                })
            }
            pluginSub.subscribers = withActionSubscriber ? [eventSubscriber, actionSubscriber] : [eventSubscriber]
            pluginSub.plugin(createContext(store))
            const after = vi.fn()
            const onError = vi.fn()
            onActionCallback({ after, args: [], name: 'run', onError })

            expect(after).toHaveBeenCalledTimes(1)
            expect(onError).toHaveBeenCalledTimes(1)
            const beforePayload = events[0]
            expect(beforePayload).toEqual({ action: 'run', args: [], invocationKey: expect.any(Symbol),
                actionId: 'event-action-store#1', operation: { kind: 'store:action', action: 'run', sequence: 1 } })
            if (!beforePayload || typeof beforePayload !== 'object' || !('invocationKey' in beforePayload)) {
                throw new Error('Missing action invocation key')
            }
            const invocationKey = beforePayload.invocationKey
            const failure = new Error('failed')
            after.mock.calls[0]![0]('result')
            onError.mock.calls[0]![0](failure)
            expect(events).toEqual([
                { action: 'run', args: [], invocationKey, actionId: 'event-action-store#1', operation: { kind: 'store:action', action: 'run', sequence: 1 } },
                { action: 'run', result: 'result', invocationKey, actionId: 'event-action-store#1', operation: { kind: 'store:action:after', action: 'run', sequence: 1 } },
                { action: 'run', error: failure, invocationKey, actionId: 'event-action-store#1', operation: { kind: 'store:action:onError', action: 'run', sequence: 1 } }
            ])
            expect(afterCallback).toHaveBeenCalledTimes(withActionSubscriber ? 1 : 0)
            expect(errorCallback).toHaveBeenCalledTimes(withActionSubscriber ? 1 : 0)
        })

        it('emits an action error when registering an event-only action outcome fails', () => {
            let onActionCallback!: (params: any) => void
            const store = {
                $id: 'event-registration-error',
                $state: {},
                $patch: vi.fn(),
                $onAction: vi.fn((callback: (params: any) => void) => { onActionCallback = callback })
            } as unknown as Store
            const before = vi.fn()
            const onErrorEvent = vi.fn()
            pluginSub.subscribers = [{
                name: 'events',
                invoke({ store }, options) {
                    if (!options) throw new Error('Missing plugin options')
                    if (!options.eventsRegistry) throw new Error('Missing events registry')
                    registerStoreEventSubscriptions(store, options, [
                        [STORE.ACTION_BEFORE, event => {
                            before(event.payload?.())
                        }],
                        [STORE.ACTION_ERROR, event => {
                            onErrorEvent(event.payload?.())
                        }]
                    ])
                    return true
                }
            }]
            pluginSub.plugin(createContext(store))
            const failure = new Error('registration failed')

            expect(() => onActionCallback({
                name: 'run',
                args: [],
                after: vi.fn(),
                onError: () => { throw failure }
            })).toThrow(failure)
            expect(before).toHaveBeenCalledWith({
                action: 'run',
                args: [],
                invocationKey: expect.any(Symbol),
                actionId: 'event-registration-error#1',
                operation: { kind: 'store:action', action: 'run', sequence: 1 }
            })
            expect(onErrorEvent).toHaveBeenCalledWith({
                action: 'run',
                error: failure,
                invocationKey: before.mock.calls[0]![0].invocationKey,
                actionId: 'event-registration-error#1',
                operation: { kind: 'store:action', action: 'run', sequence: 1 }
            })
        })

        it('should trace async callback rejections and still register after callbacks', async () => {
            let onActionCallback: ((params: any) => void) | undefined
            const mockStore = {
                $id: 'async-action-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $onAction: vi.fn((cb: (params: any) => void) => { onActionCallback = cb })
            } as unknown as Store
            const traceError = vi.spyOn(pluginSub as any, 'reportError').mockImplementation(() => { })
            const subscriber: StoreSubscriberInterface = {
                name: 'async-action',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
                storeOnActionSubscription: () => ({
                    store: mockStore,
                    callback: async ({ after }: any) => {
                        after(() => { })
                        throw new Error('async failure')
                    },
                }),
            }

            pluginSub.subscribers = [subscriber]
            pluginSub.plugin({ store: mockStore, options: {} } as any)

            const after = vi.fn()
            expect(() => onActionCallback!({ after, args: [], name: 'act', onError: vi.fn() })).not.toThrow()
            expect(after).toHaveBeenCalledTimes(1)

            await new Promise(resolve => setTimeout(resolve, 0))
            expect(traceError).toHaveBeenCalledWith(
                mockStore, 'debug:pluginorchestrator:store:onaction:callback:error', expect.any(Error), expect.any(Function)
            )
        })

        it('should skip $onAction wiring when there are no subscriptions', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'no-action-subs',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }
            const mockStore = {
                $id: 'no-action-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $onAction: vi.fn()
            } as unknown as Store

            pluginSub = new PluginOrchestrator([subscriber])
            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(mockStore.$onAction).not.toHaveBeenCalled()
        })
    })

    describe('async hydration error handling', () => {
        const flushMicrotasks = () => new Promise(resolve => setTimeout(resolve, 0))

        it('should log hydrate promise rejections without breaking registration', async () => {
            const afterHydration = vi.fn()
            const subscriber: StoreSubscriberInterface = {
                name: 'async-hydrate-failure',
                invoke: vi.fn().mockReturnValue(true),
                hydrate: vi.fn(() => Promise.reject(new Error('async hydrate failure'))),
                afterHydration,
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'async-hydrate-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)
            await flushMicrotasks()

            expect(afterHydration).not.toHaveBeenCalled()
            expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ level: 'error', namespace: expect.stringContaining('subscriber:hydrate') }))
        })

        it('should log afterHydration promise rejections without breaking registration', async () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'async-after-hydration-failure',
                invoke: vi.fn().mockReturnValue(true),
                afterHydration: vi.fn(() => Promise.reject(new Error('async afterHydration failure'))),
                subscriptions: undefined,
            }

            pluginSub.subscribers = [subscriber]

            const mockStore = {
                $id: 'async-after-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
            } as unknown as Store

            pluginSub.plugin({ store: mockStore, options: {} } as any)
            await flushMicrotasks()

            expect(errorHandler).toHaveBeenCalledWith(expect.objectContaining({ level: 'error', namespace: expect.stringContaining('subscriber:afterhydration') }))
        })
    })

    describe('registerStoreCleanup coverage', () => {
        it('should not wrap $dispose twice when plugin is called again for the same store', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'rewire',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }
            const originalDispose = vi.fn()
            const mockStore = {
                $id: 'rewire-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn(),
                $dispose: originalDispose
            } as unknown as Store

            pluginSub.subscribers = [subscriber]
            pluginSub.plugin({ store: mockStore, options: {} } as any)

            const firstWrappedDispose = mockStore.$dispose

            pluginSub.plugin({ store: mockStore, options: {} } as any)

            expect(mockStore.$dispose).toBe(firstWrappedDispose)

            mockStore.$dispose!()

            expect(originalDispose).toHaveBeenCalledTimes(1)
        })

        it('should leave stores without $dispose untouched', () => {
            const subscriber: StoreSubscriberInterface = {
                name: 'no-dispose',
                invoke: vi.fn().mockReturnValue(true),
                subscriptions: undefined,
            }
            const mockStore = {
                $id: 'no-dispose-store',
                $state: {},
                $patch: vi.fn(),
                $reset: vi.fn()
            } as unknown as Store

            pluginSub.subscribers = [subscriber]

            expect(() => pluginSub.plugin({ store: mockStore, options: {} } as any)).not.toThrow()
            expect(mockStore.$dispose).toBeUndefined()
            expect((mockStore as any).__piniaPluginSubscriptionDisposed).toBeUndefined()
        })
    })

    describe('defaultHydrationScheduler', () => {
        it('should run the callback through setTimeout', async () => {
            vi.useFakeTimers()
            try {
                const callback = vi.fn()

                    ; (pluginSub as any)._policy.resolveHydrationScheduler({})(callback)

                expect(callback).not.toHaveBeenCalled()

                await vi.advanceTimersByTimeAsync(0)

                expect(callback).toHaveBeenCalledTimes(1)
            } finally {
                vi.useRealTimers()
            }
        })
    })
})
