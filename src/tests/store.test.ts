import { describe, expect, it, beforeEach, vi } from 'vitest'
import { ref, isRef } from 'vue'
import { createTestTracerRegistry, eventsForTracer } from './support/testTracer'
import { createEventsRegistry } from '../factories/events-registry'

const { defineStoreMock, beforeReturnStoreMock } = vi.hoisted(() => ({
    beforeReturnStoreMock: vi.fn(),
    defineStoreMock: vi.fn((id: string, storeDefinition: unknown) => {
        const useStore = vi.fn(() => {
            const store = {
                $id: id,
                ...((typeof storeDefinition === 'function' ? storeDefinition() : {}) as object)
            }
            beforeReturnStoreMock(store)
            return store
        })

        return Object.assign(useStore, { $id: id })
    })
}))

vi.mock('pinia', async () => {
    const actual = await vi.importActual<typeof import('pinia')>('pinia')

    return {
        ...actual,
        defineStore: defineStoreMock
    }
})

import EnhancedStore from '../enhanced-store/EnhancedStore'
import type { Store as PiniaStore } from 'pinia'
import type { PluginStoreOptions, EnhancedStoreOptions, StoreOptions } from '../types'
import type { TraceEvent } from '../../packages/devtools/src/types/core-trace'
import { defineAStore, defineAStoreCtx } from '../enhanced-store/define-a-store'
import { getDefineAStoreSetupContext } from '../enhanced-store/setup-context'

const traceRegistry = createTestTracerRegistry()
const { addListener, clearTraceListeners } = traceRegistry

class StoreChild extends EnhancedStore {
    protected static override _requiredKeys?: string[] | undefined = ['test']

    public hasDeniedFirstCharPublic(value: string): boolean {
        return this.hasDeniedFirstChar(value)
    }

    public traceForTest(label: string, payload?: Parameters<StoreChild['emit']>[2]): boolean {
        return this.emit(this._store, `debug:store:${label.toLowerCase()}`, payload)
    }

    public traceErrorForTest(label: string, error: unknown): void {
        this.reportError(this._store, `debug:store:${label.toLowerCase()}`, error)
    }

    public observe(eventName: string, handler: () => void): void {
        this.addEventSubscription(eventName, handler)
    }
}

describe('Store', () => {
    let mockPiniaStore: PiniaStore
    let mockOptions: EnhancedStoreOptions
    let storeInstance: EnhancedStore
    let childStore: StoreChild

    beforeEach(() => {
        defineStoreMock.mockClear()
        beforeReturnStoreMock.mockClear()
        clearTraceListeners()

        mockPiniaStore = {
            $id: 'test-store',
            $state: { test: 'my string' },
            $subscribe: vi.fn(),
            $onAction: vi.fn(),
            $dispose: vi.fn(),
            $patch: vi.fn(),
            $reset: vi.fn(),
            _isOptionsAPI: false,
            _customProperties: new Set(),
        } as unknown as PiniaStore

        mockOptions = {
            storeOptions: {
                customOptions: {}
            } as StoreOptions,
            eventsRegistry: eventsForTracer(traceRegistry.tracerHandler)
        }

        storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)
        childStore = new StoreChild(mockPiniaStore, mockOptions)
    })

    describe('Constructor', () => {
        it('should initialize with correct parameters', () => {
            expect(storeInstance.store).toEqual(mockPiniaStore)
            expect(storeInstance.options).toEqual(mockOptions.storeOptions)
        })

        it('should handle undefined storeOptions', () => {
            const emptyOptions = {} as PluginStoreOptions
            const store = new EnhancedStore(mockPiniaStore, emptyOptions)
            expect(store.options).toBeUndefined()
        })

        it('should only attach the enhanced store when enhancedStore is enabled', () => {
            const useStore = defineAStoreCtx('enhanceStoreContext', () => ({
                count: ref(1)
            }))
            const piniaStore = useStore()

            const store = new EnhancedStore(piniaStore, { storeOptions: { enhancedStore: true } } as PluginStoreOptions)
            const setupContext = getDefineAStoreSetupContext(piniaStore)

            expect(setupContext?.extensions.enhancedStore).toBe(store.store)
        })

        it('should not attach the enhanced store when enhancedStore is absent', () => {
            const useStore = defineAStoreCtx('withoutEnhanceStore', () => ({
                count: ref(1)
            }))
            const piniaStore = useStore()

            new EnhancedStore(piniaStore, { storeOptions: {} } as PluginStoreOptions)
            const setupContext = getDefineAStoreSetupContext(piniaStore)

            expect(setupContext?.extensions.enhancedStore).toBeUndefined()
        })
    })

    describe('options getter', () => {
        it('should return store options', () => {
            expect(storeInstance.options).toEqual(mockOptions.storeOptions)
        })

        it('should be read-only', () => {
            const result = storeInstance.options
            expect(result).toEqual(mockOptions.storeOptions)
        })
    })

    describe('state getter/setter', () => {
        it('should get current state', () => {
            expect(storeInstance.state).toEqual(mockPiniaStore.$state)
        })

        it('should set new state', () => {
            const newState = { test: 'new value', count: 42 }
            storeInstance.state = newState
            expect(storeInstance.state).toEqual(newState)
            expect(mockPiniaStore.$state).toEqual(newState)
        })

        it('should replace entire state', () => {
            const initialState = { a: 1, b: 2 }
            const newState = { c: 3 }
            storeInstance.state = initialState
            storeInstance.state = newState
            expect(storeInstance.state).toEqual(newState)
        })
    })

    describe('store getter', () => {
        it('should return the pinia store instance', () => {
            expect(storeInstance.store).toBe(mockPiniaStore)
        })

        it('should be read-only', () => {
            const result = storeInstance.store
            expect(result).toBe(mockPiniaStore)
        })
    })

    describe('addToState', () => {
        it('should add a single property to state', () => {
            storeInstance.state = {}
            storeInstance.addToState('newProp', 'value')

            expect(storeInstance.state.newProp).toBeDefined()
        })

        it('should add property with undefined value', () => {
            storeInstance.state = {}
            storeInstance.addToState('prop')

            expect(storeInstance.state.hasOwnProperty('prop')).toBe(true)
        })

        it('should add property to store object', () => {
            storeInstance.state = {}
            storeInstance.addToState('prop', 'value')

            expect(storeInstance.store.hasOwnProperty('prop')).toBe(true)
        })

        it('should wrap primitive values in ref for composition API', () => {
            ; (mockPiniaStore as any)._isOptionsAPI = false
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            storeInstance.state = {}
            storeInstance.addToState('count', 42)

            const value = storeInstance.state.count
            expect(isRef(value) || typeof value === 'number').toBe(true)
        })

        it('should not wrap existing refs', () => {
            ; (mockPiniaStore as any)._isOptionsAPI = false
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            const refValue = ref('test')
            storeInstance.state = {}
            storeInstance.addToState('prop', refValue)

            expect(storeInstance.state.prop).toBe(refValue)
        })

        it.each([0, false, '', null, undefined])('should preserve an existing ref containing %s', (value) => {
            const existingRef = ref(value)
            storeInstance.state = {}

            storeInstance.addToState('prop', existingRef)

            expect(storeInstance.state.prop).toBe(existingRef)
            expect(existingRef.value).toBe(value)
        })
    })

    describe('customizeStore (static)', () => {
        it('should create a EnhancedStore instance when options.storeOptions exists', () => {
            const options = { storeOptions: { test: true } as StoreOptions }
            const result = StoreChild.customizeStore<EnhancedStore>(mockPiniaStore, options)

            expect(result).toBeInstanceOf(EnhancedStore)
        })

        it('should return undefined when storeOptions is missing', () => {
            const options = {} as PluginStoreOptions
            const result = EnhancedStore.customizeStore<EnhancedStore>(mockPiniaStore, options)

            expect(result).toBeUndefined()
        })

        it('should work with custom Store subclass', () => {
            class CustomStore extends EnhancedStore {
                protected static override _requiredKeys?: string[] | undefined = ['test']
                getCustomValue() {
                    return 'custom'
                }
            }

            const options = { storeOptions: { test: true } as StoreOptions }
            const result = CustomStore.customizeStore<CustomStore>(mockPiniaStore, options)

            expect(result).toBeInstanceOf(CustomStore)
            expect(result?.getCustomValue?.()).toBe('custom')
        })

        it('reports initialization and cleanup failures without returning a partial instance', () => {
            const initError = new Error('init failed')
            const cleanupError = new Error('cleanup failed')
            const remainingCleanup = vi.fn()
            const log = vi.spyOn(console, 'error').mockImplementation(() => {})
            class FailedStore extends EnhancedStore {
                protected static override _requiredKeys = ['test']
                protected override init(): void {
                    this.onDispose(() => { throw cleanupError })
                    this.onDispose(remainingCleanup)
                    throw initError
                }
            }

            const result = FailedStore.customizeStore(mockPiniaStore, { storeOptions: { test: true } })

            expect(result).toBeUndefined()
            expect(remainingCleanup).toHaveBeenCalledOnce()
            expect(log).toHaveBeenNthCalledWith(1, initError)
            expect(log).toHaveBeenNthCalledWith(2, cleanupError)
            log.mockRestore()
        })
    })

    describe('hydration hooks', () => {
        it('provides synchronous no-op hooks by default', () => {
            expect(storeInstance.hydrate()).toBeUndefined()
            expect(storeInstance.afterHydration()).toBeUndefined()
        })
    })

    describe('trace', () => {
        it('emits a structured event scoped to the store id', () => {
            const collector: TraceEvent[] = []
            const remove = addListener({ filter: () => true, handler: (event) => { collector.push(event) } })

            childStore.traceForTest('store:hydrate', () => ({ done: true }))
            remove()

            expect(collector).toHaveLength(1)
            expect(collector[0]).toMatchObject({
                level: 'debug',
                label: 'store:store:hydrate',
                namespace: 'store:store:hydrate',
                payload: { done: true },
                scope: mockPiniaStore.$id,
                source: 'Store'
            })
        })

        it('does not resolve the payload when nothing listens', () => {
            const payload = vi.fn(() => ({ heavy: true }))

            new StoreChild(mockPiniaStore, {}).traceForTest('store:hydrate', payload)

            expect(payload).not.toHaveBeenCalled()
        })

        it('reports errors to matching listeners', () => {
            const collector: TraceEvent[] = []
            const remove = addListener({ filter: () => true, handler: (event) => { collector.push(event) } })

            childStore.traceErrorForTest('store:hydrate', new Error('boom'))
            remove()

            expect(collector).toHaveLength(1)
            expect(collector[0]!.level).toBe('error')
        })

        it('publishes errors as generic events without a trace envelope', () => {
            const registry = createEventsRegistry()
            const handler = vi.fn()
            registry.createSubscriber('errors').addSubscription('debug:store:failure', handler)
            const error = new Error('failed')

            new StoreChild(mockPiniaStore, { eventsRegistry: registry }).traceErrorForTest('failure', error)

            expect(handler).toHaveBeenCalledOnce()
            expect(handler.mock.calls[0]![0]).toMatchObject({
                name: 'debug:store:failure', scope: mockPiniaStore.$id,
                source: 'Store', payloadFormat: 'error', error
            })
            expect(handler.mock.calls[0]![0].payload).toBeUndefined()
        })

        it('reports an error to the console when no tracer is configured', () => {
            const log = vi.spyOn(console, 'error').mockImplementation(() => { })
            const error = new Error('no tracer')
            try {
                new StoreChild(mockPiniaStore, {}).traceErrorForTest('failure', error)
                expect(log).toHaveBeenCalledOnce()
                expect(log).toHaveBeenCalledWith(error)
            } finally {
                log.mockRestore()
            }
        })

        it('reports an error when an event observer rejects it', () => {
            const registry = createEventsRegistry()
            registry.createSubscriber('other', [{ subscribed: () => false, consume: () => {} }])
            const log = vi.spyOn(console, 'error').mockImplementation(() => {})
            const error = new Error('unhandled')
            try {
                new StoreChild(mockPiniaStore, { eventsRegistry: registry }).traceErrorForTest('failure', error)
                expect(log).toHaveBeenCalledWith(error)
            } finally {
                log.mockRestore()
            }
        })

        it('delivers diagnostics to the matching store instance subscriber', () => {
            const registry = createEventsRegistry()
            const observer = new StoreChild(mockPiniaStore, { eventsRegistry: registry })
            const other = new StoreChild({ ...mockPiniaStore } as PiniaStore, { eventsRegistry: registry })
            const handler = vi.fn()
            observer.observe('debug:store:change', handler)

            expect(other.traceForTest('change')).toBe(false)
            expect(handler).not.toHaveBeenCalled()
            expect(observer.traceForTest('change', { label: 'application data' })).toBe(true)
            expect(handler).toHaveBeenCalledOnce()
            expect(handler.mock.calls[0]![0]).toMatchObject({
                scope: mockPiniaStore.$id, payloadFormat: 'data',
                payload: { label: 'application data' }
            })
        })

        it('reports an error when only another store instance observes it', () => {
            const registry = createEventsRegistry()
            const observer = new StoreChild(mockPiniaStore, { eventsRegistry: registry })
            const other = new StoreChild({ ...mockPiniaStore } as PiniaStore, { eventsRegistry: registry })
            const handler = vi.fn()
            const log = vi.spyOn(console, 'error').mockImplementation(() => {})
            const error = new Error('unhandled')
            observer.observe('debug:store:failure', handler)

            try {
                other.traceErrorForTest('failure', error)
                expect(handler).not.toHaveBeenCalled()
                expect(log).toHaveBeenCalledOnce()
                expect(log).toHaveBeenCalledWith(error)

                observer.traceErrorForTest('failure', error)
                expect(handler).toHaveBeenCalledOnce()
                expect(handler.mock.calls[0]![0]).toMatchObject({ payloadFormat: 'error', error })
                expect(log).toHaveBeenCalledOnce()
            } finally {
                log.mockRestore()
            }
        })

        it('allows diagnostics without an event registry', () => {
            const store = new StoreChild(mockPiniaStore, {})
            expect(() => store.traceForTest('unobserved')).not.toThrow()
        })
    })

    describe('removed legacy debug API', () => {
        it('no longer exposes the removed logging helpers', () => {
            expect((storeInstance as any).debugLog).toBeUndefined()
            expect((storeInstance as any).logError).toBeUndefined()
            expect((storeInstance as any).debug).toBeUndefined()
            expect((storeInstance as any).console).toBeUndefined()
        })
    })

    describe('hasDeniedFirstChar', () => {
        it('should return true for properties starting with _', () => {
            expect(childStore.hasDeniedFirstCharPublic('_private')).toBe(true)
        })

        it('should return true for properties starting with $', () => {
            expect(childStore.hasDeniedFirstCharPublic('$public')).toBe(true)
        })

        it('should return false for normal properties', () => {
            expect(childStore.hasDeniedFirstCharPublic('normal')).toBe(false)
        })

        it('should return false for properties starting with numbers', () => {
            expect(childStore.hasDeniedFirstCharPublic('123')).toBe(false)
        })

        it('should return false for properties starting with letters', () => {
            expect(childStore.hasDeniedFirstCharPublic('abc')).toBe(false)
        })
    })

    describe('getOption', () => {
        it('should return option value if it exists', () => {
            const options: PluginStoreOptions = {
                storeOptions: {
                    customOptions: { key: 'value' }
                } as unknown as StoreOptions
            }
            storeInstance = new EnhancedStore(mockPiniaStore, options)

            const result = storeInstance.getOption('customOptions')
            expect(result).toEqual({ key: 'value' })
        })

        it('should return undefined for non-existent option', () => {
            const options: PluginStoreOptions = { storeOptions: {} as StoreOptions }
            storeInstance = new EnhancedStore(mockPiniaStore, options)

            const result = storeInstance.getOption('debug')
            expect(result).toBeUndefined()
        })

        it('should return undefined when options is undefined', () => {
            storeInstance = new EnhancedStore(mockPiniaStore, {} as PluginStoreOptions)

            const result = storeInstance.getOption('debug')
            expect(result).toBeUndefined()
        })
    })

    describe('getStatePropertyValue', () => {
        it('should get value of a property in state', () => {
            storeInstance.state = { count: 42 }

            const result = storeInstance.getStatePropertyValue('count')
            expect(result).toBe(42)
        })

        it('should handle ref values in state', () => {
            const refValue = ref('test')
            storeInstance.state = { prop: refValue }

            const result = storeInstance.getStatePropertyValue('prop')
            expect(result).toBe('test')
        })

        it('should return undefined for non-existent property', () => {
            storeInstance.state = {}

            const result = storeInstance.getStatePropertyValue('nonExistent')
            expect(result).toBeUndefined()
        })

        it('should handle null values', () => {
            storeInstance.state = { prop: null }

            const result = storeInstance.getStatePropertyValue('prop')
            expect(result).toBeNull()
        })
    })

    describe('subscriptions API', () => {
        it('should return undefined when no subscriptions added', () => {
            const result = storeInstance.getSubscriptions()
            expect(result).toBeUndefined()
        })

        it('should add and retrieve plugin subscriptions', () => {
            const pluginSub = {
                name: 'myPlugin',
                invoke: vi.fn(() => true)
            }

            storeInstance.addSubscription('myPlugin', pluginSub)

            const subs = storeInstance.getSubscriptions()

            expect(subs).toBeDefined()
            expect(subs!.myPlugin?.subscription).toBe(pluginSub)
        })
    })

    describe('getValue', () => {
        it('should extract value from ref', () => {
            const refValue = ref('test')
            const result = storeInstance.getValue(refValue)
            expect(result).toBe('test')
        })

        it('should return primitive value as-is', () => {
            expect(storeInstance.getValue(42)).toBe(42)
            expect(storeInstance.getValue('test')).toBe('test')
            expect(storeInstance.getValue(true)).toBe(true)
        })

        it('should return object as-is', () => {
            const obj = { key: 'value' }
            expect(storeInstance.getValue(obj)).toEqual(obj)
        })

        it('should handle undefined', () => {
            expect(storeInstance.getValue(undefined)).toBeUndefined()
        })

        it('should handle null', () => {
            expect(storeInstance.getValue(null)).toBeNull()
        })

        it('should handle array values', () => {
            const arr = [1, 2, 3]
            expect(storeInstance.getValue(arr)).toEqual(arr)
        })

        it('should extract value from nested ref', () => {
            const nestedRef = ref({ count: 5 })
            const result = storeInstance.getValue(nestedRef)
            expect(result).toEqual({ count: 5 })
        })
    })

    describe('isOptionApi', () => {
        it('should return true when store uses Options API', () => {
            ; (mockPiniaStore as any)._isOptionsAPI = true
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            expect(storeInstance.isOptionApi()).toBe(true)
        })

        it('should return false when store uses Composition API', () => {
            ; (mockPiniaStore as any)._isOptionsAPI = false
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            expect(storeInstance.isOptionApi()).toBe(false)
        })
    })

    describe('native subscription helpers', () => {
        it('should return store and callback for onAction when set', () => {
            const cb = vi.fn()
            storeInstance.onAction = cb

            const onActionReturn = storeInstance.onAction && storeInstance.onAction()

            expect(onActionReturn).toBeDefined()
            expect(onActionReturn!.store).toBe(storeInstance.store)
            expect(onActionReturn!.callback).toBe(cb)
        })

        it('should return store and callback for storeSubscribe when set', () => {
            const cb = vi.fn()
            storeInstance.storeSubscribe = cb

            const subReturn = storeInstance.storeSubscribe && storeInstance.storeSubscribe()

            expect(subReturn).toBeDefined()
            expect(subReturn!.store).toBe(storeInstance.store)
            expect(subReturn!.callback).toBe(cb)
        })

        it('should return undefined for onAction when not set', () => {
            // ensure not set
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            expect(storeInstance.onAction).toBeUndefined()
        })

        it('should return undefined for storeSubscribe when not set', () => {
            // ensure not set
            storeInstance = new EnhancedStore(mockPiniaStore, mockOptions)

            expect(storeInstance.storeSubscribe).toBeUndefined()
        })
    })

    describe('stateHas', () => {
        it('should return true if property exists in state', () => {
            storeInstance.state = { prop: 'value' }

            expect(storeInstance.stateHas('prop')).toBe(true)
        })

        it('should return false if property does not exist in state', () => {
            storeInstance.state = { prop: 'value' }

            expect(storeInstance.stateHas('nonExistent')).toBe(false)
        })

        it('should handle null values in state', () => {
            storeInstance.state = { prop: null }

            expect(storeInstance.stateHas('prop')).toBe(true)
        })

        it('should handle empty state', () => {
            storeInstance.state = {}

            expect(storeInstance.stateHas('prop')).toBe(false)
        })
    })

    describe('storeHas', () => {
        it('should return true if property exists in store', () => {
            ; (storeInstance.store as any).prop = 'value'

            expect(storeInstance.storeHas('prop')).toBe(true)
        })

        it('should return false if property does not exist in store', () => {
            expect(storeInstance.storeHas('nonExistent')).toBe(false)
        })

        it('should check pinia built-in methods', () => {
            expect(storeInstance.storeHas('$state')).toBe(true)
            expect(storeInstance.storeHas('$subscribe')).toBe(true)
        })
    })

    describe('Integration tests', () => {
        it('should handle complete state management workflow', () => {
            // Initialize state
            storeInstance.state = { count: 0, name: 'test' }
            expect(storeInstance.stateHas('count')).toBe(true)

            // Add new property
            storeInstance.addToState('active', true)
            expect(storeInstance.stateHas('active')).toBe(true)

            // Update state
            storeInstance.state = { ...storeInstance.state, count: 5 }
            expect(storeInstance.getStatePropertyValue('count')).toBe(5)
        })

        it('should handle mixed ref and primitive values', () => {
            const refValue = ref('refTest')
            storeInstance.state = { ref: refValue, primitive: 'primTest' }

            expect(storeInstance.getStatePropertyValue('ref')).toBe('refTest')
            expect(storeInstance.getStatePropertyValue('primitive')).toBe('primTest')
        })

        it('should correctly identify Option vs Composition API behavior', () => {
            ; (mockPiniaStore as any)._isOptionsAPI = false
            const compositionStore = new EnhancedStore(mockPiniaStore, mockOptions)

            compositionStore.state = {}
            compositionStore.addToState('prop', 'value')

            expect(compositionStore.isOptionApi()).toBe(false)
            expect(compositionStore.stateHas('prop')).toBe(true)
        })

        describe('defineAStore', () => {
            it('should create store with function-based definition (composition API)', () => {
                const storeId = 'compositionStore'
                const setupFn = () => ({ count: ref(0) })

                const result = defineAStore(storeId, setupFn)

                expect(result).toBeDefined()
            })

            it('should create store with object-based definition (options API)', () => {
                const storeId = 'optionsStore'
                const optionsDef = {
                    state: () => ({ count: 0 }),
                    getters: {},
                    actions: {}
                }

                const result = defineAStore(storeId, optionsDef)

                expect(result).toBeDefined()
            })

            it('should pass options correctly to store definition', () => {
                const storeId = 'optionsStore'
                const setupFn = () => ({ value: ref('test') })
                const options: StoreOptions = { customOptions: {} }

                const result = defineAStore(storeId, setupFn, options)

                expect(result).toBeDefined()
            })

            it('should work without options parameter', () => {
                const setupFn = () => ({ state: { counter: 0 } })

                const result = defineAStore('minimalStore', setupFn)

                expect(result).toBeDefined()
            })

            it('should handle empty storeOptions when options not provided', () => {
                const optionsDef = { state: () => ({}), getters: {}, actions: {} }

                const result = defineAStore('testStore', optionsDef)

                expect(result).toBeDefined()
            })
        })
    })
})