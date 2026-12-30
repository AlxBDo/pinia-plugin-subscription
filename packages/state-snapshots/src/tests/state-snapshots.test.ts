import { createPinia, defineStore } from 'pinia'
import { createEventPublisher, createEventsRegistry, EnhancedStore, PluginOrchestrator, StoreSubscriber, STORE_EVENTS } from 'pinia-plugin-subscription/helpers'
import { createApp } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import StateSnapshots from '../core/StateSnapshots'
import { StateSnapshotsSubscriberClass } from '../plugin/StateSnapshotsSubscriber'

import type { PiniaPluginContext } from 'pinia'

function createContext(storeOptions?: PiniaPluginContext['options']['storeOptions']): PiniaPluginContext {
    const pinia = createPinia()
    const store = defineStore('snapshots', {
        state: () => ({ count: 0, text: 'initial', nested: { value: 1 } }),
        actions: {
            update(value: number, fail = false) {
                this.count = value
                this.text = 'changed'
                if (fail) throw new Error('action failed')
                return value
            },
            async updateLater(value: number, gate: Promise<void>) {
                this.count = value
                await gate
                throw new Error(`failed ${value}`)
            }
        }
    })(pinia)
    return { app: createApp({}), pinia, store, options: { actions: {}, ...(storeOptions && { storeOptions }) } }
}

function install(context: PiniaPluginContext, subscriber = new StateSnapshotsSubscriberClass()) {
    new PluginOrchestrator([subscriber]).plugin(context)
    return subscriber
}

afterEach(() => vi.restoreAllMocks())

describe('StateSnapshotsSubscriberClass', () => {
    it('exposes reset subscriptions early and captures later synchronous state only once', () => {
        const context = createContext({ overrideReset: true })
        const originalReset = context.store.$reset
        const callback = vi.fn()
        const laterSubscriber = {
            name: 'later',
            invoke: ({ store }: PiniaPluginContext) => {
                expect(store.$reset).toBe(originalReset)
                expect(store.$onResetStore).toBeTypeOf('function')
                store.$onResetStore!(callback)
                store.count = 8
                store.$reset()
                expect(store.count).toBe(0)
                expect(callback).not.toHaveBeenCalled()
                store.count = 5
                store.$state.added = 'initial'
                return true
            }
        }
        const plugin = new PluginOrchestrator([laterSubscriber, new StateSnapshotsSubscriberClass()])
        plugin.plugin(context)

        context.store.count = 10
        context.store.$state.added = 'changed'
        plugin.plugin(context)
        context.store.$reset()
        expect(context.store.count).toBe(5)
        expect(context.store.$state.added).toBe('initial')
        expect(callback).toHaveBeenCalledOnce()
        context.store.$dispose()
    })

    it('captures automatic rollback before later action event handlers mutate state', () => {
        const context = createContext({ rollbackAfterFailure: { update: ['count'] } })
        class MutatingStore extends EnhancedStore {
            protected static override _requiredKeysValidation: false = false
            protected override init(): void {
                this.addEventSubscription(STORE_EVENTS.ACTION_BEFORE, () => { this.state.count = 12 })
            }
        }
        class MutatingSubscriber extends StoreSubscriber<MutatingStore> {
            protected _name = 'mutating-subscriber'
            constructor() { super(MutatingStore) }
        }
        new PluginOrchestrator([new MutatingSubscriber(), new StateSnapshotsSubscriberClass()]).plugin(context)

        expect(() => context.store.update(3, true)).toThrow('action failed')
        expect(context.store.count).toBe(0)
        context.store.$dispose()
    })

    it('does not include later deferred subscriber changes in the reset state', () => {
        const context = createContext({ overrideReset: true })
        const scheduled: (() => void)[] = []
        const deferredSubscriber = {
            name: 'deferred',
            execution: { hydration: 'defer' as const },
            hydrationScheduler: (run: () => void) => { scheduled.push(run) },
            invoke: ({ store }: PiniaPluginContext) => {
                store.count = 5
                return true
            }
        }
        new PluginOrchestrator(
            [deferredSubscriber, new StateSnapshotsSubscriberClass()],
            { runtimeEnvironment: 'client' }
        ).plugin(context)
        expect(scheduled).toHaveLength(1)
        scheduled[0]!()
        expect(context.store.count).toBe(5)
        context.store.$reset()
        expect(context.store.count).toBe(0)
        context.store.$dispose()
    })

    it('removes the early collector if the final snapshot cannot be captured', () => {
        const context = createContext({ overrideReset: true })
        const originalReset = context.store.$reset
        const callback = vi.fn()
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const laterSubscriber = {
            name: 'later',
            invoke: ({ store }: PiniaPluginContext) => {
                store.$onResetStore!(callback)
                store.$state.unsupported = () => {}
                return true
            }
        }
        new PluginOrchestrator([laterSubscriber, new StateSnapshotsSubscriberClass()]).plugin(context)

        expect(context.store.$reset).toBe(originalReset)
        expect(context.store.$onResetStore).toBeUndefined()
        expect(callback).not.toHaveBeenCalled()
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Failed to capture initial reset state'), expect.any(Error))
        context.store.$dispose()
    })

    it('does not install a wrapper when no snapshot option is enabled', () => {
        const context = createContext()
        const reset = context.store.$reset
        const subscriber = install(context)

        expect(subscriber.getStoreInstance(context.store)).toBeUndefined()
        expect(context.store.$reset).toBe(reset)
        expect(context.store.$rollbackAfterFailure).toBeUndefined()
        expect(context.store.$onResetStore).toBeUndefined()
    })

    it('applies global reset and manual rollback flags without mutating store options', async () => {
        const context = createContext()
        const subscriber = new StateSnapshotsSubscriberClass()
        subscriber.overrideReset = true
        subscriber.rollbackAfterFailure = true
        install(context, subscriber)

        expect(context.options.storeOptions).toBeUndefined()
        expect(subscriber.getStoreInstance(context.store)).toBeInstanceOf(StateSnapshots)
        await expect(context.store.$rollbackAfterFailure({ action: 'update' }, [4, true])).rejects.toThrow('action failed')
        expect(context.store.count).toBe(0)
        context.store.count = 8
        context.store.$reset()
        expect(context.store.count).toBe(0)
    })

    it('preserves per-action rollback configuration when the global flag is enabled', () => {
        const context = createContext({ rollbackAfterFailure: { update: ['count'] } })
        const subscriber = new StateSnapshotsSubscriberClass()
        subscriber.rollbackAfterFailure = true
        install(context, subscriber)

        expect(() => context.store.update(3, true)).toThrow('action failed')
        expect(context.store.count).toBe(0)
        expect(context.store.text).toBe('changed')
    })
})

describe('StateSnapshots', () => {
    it('accepts direct action payloads and reports invalid ones', () => {
        const context = createContext({ rollbackAfterFailure: { update: ['count'] } })
        const eventsRegistry = createEventsRegistry()
        new PluginOrchestrator([new StateSnapshotsSubscriberClass()], { eventsRegistry }).plugin(context)
        const publisher = createEventPublisher(eventsRegistry, { source: 'test', store: context.store })
        const invocationKey = Symbol('update')
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})

        publisher.emit(STORE_EVENTS.ACTION_BEFORE, { action: 'update', invocationKey })
        context.store.count = 42
        publisher.emit(STORE_EVENTS.ACTION_ON_ERROR, { action: 'update', invocationKey, error: new Error('failed') })
        expect(context.store.count).toBe(0)

        publisher.emit(STORE_EVENTS.ACTION_BEFORE, { action: 'update' })
        expect(log).toHaveBeenCalledWith(
            '[EventSubscription] Error consuming event:',
            expect.objectContaining({ message: `Invalid payload for event '${STORE_EVENTS.ACTION_BEFORE}'` })
        )
        context.store.$dispose()
    })

    it('installs and rolls back independently for store instances with the same id', () => {
        const first = createContext({ rollbackAfterFailure: { update: ['count'] } })
        const second = createContext({ rollbackAfterFailure: { update: ['count'] } })
        const plugin = new PluginOrchestrator([new StateSnapshotsSubscriberClass()])
        plugin.plugin(first)
        plugin.plugin(second)

        try {
            expect.soft(first.store.$rollbackAfterFailure).toBeTypeOf('function')
            expect.soft(second.store.$rollbackAfterFailure).toBeTypeOf('function')
            second.store.count = 10
            expect(() => first.store.update(3, true)).toThrow('action failed')
            expect.soft(first.store.count).toBe(0)
            expect.soft(second.store.count).toBe(10)

            expect(() => second.store.update(7, true)).toThrow('action failed')
            expect.soft(second.store.count).toBe(10)
            expect.soft(first.store.count).toBe(0)
        } finally {
            first.store.$dispose()
            second.store.$dispose()
        }
    })

    it('restores selected keys after a failing action but keeps successful changes', () => {
        const context = createContext({ rollbackAfterFailure: { update: ['count'] } })
        install(context)

        expect(context.store.update(2)).toBe(2)
        expect(() => context.store.update(7, true)).toThrow('action failed')
        expect(context.store.count).toBe(2)
        expect(context.store.text).toBe('changed')
    })

    it('tracks overlapping automatic snapshots independently', async () => {
        const context = createContext({ rollbackAfterFailure: { updateLater: 'all' } })
        install(context)
        let releaseFirst!: () => void
        let releaseSecond!: () => void
        const firstGate = new Promise<void>(resolve => { releaseFirst = resolve })
        const secondGate = new Promise<void>(resolve => { releaseSecond = resolve })
        const first = context.store.updateLater(1, firstGate)
        const second = context.store.updateLater(2, secondGate)

        releaseSecond()
        await expect(second).rejects.toThrow('failed 2')
        expect(context.store.count).toBe(1)
        releaseFirst()
        await expect(first).rejects.toThrow('failed 1')
        expect(context.store.count).toBe(0)
    })

    it('offers manual rollback with true without automatically rolling back actions', async () => {
        const context = createContext({ rollbackAfterFailure: true })
        install(context)

        expect(context.store.$onResetStore).toBeUndefined()
        expect(() => context.store.update(3, true)).toThrow('action failed')
        expect(context.store.count).toBe(3)
        await expect(context.store.$rollbackAfterFailure({ action: 'update', stateKeys: ['count'] }, [9, true]))
            .rejects.toThrow('action failed')
        expect(context.store.count).toBe(3)
        await expect(context.store.$rollbackAfterFailure({ action: 'update' }, [6])).resolves.toBeUndefined()
        expect(context.store.count).toBe(6)
        await expect(context.store.$rollbackAfterFailure({ action: '$reset' })).rejects.toThrow('Invalid rollback action')
        await expect(context.store.$rollbackAfterFailure({ action: 'missing' })).rejects.toThrow('Invalid rollback action')
    })

    it('releases pending snapshots when the store is disposed', async () => {
        const context = createContext({ rollbackAfterFailure: true })
        install(context)
        let release!: () => void
        const gate = new Promise<void>(resolve => { release = resolve })
        const pending = context.store.$rollbackAfterFailure({ action: 'updateLater' }, [7, gate])

        context.store.$dispose()
        release()
        await expect(pending).rejects.toThrow('failed 7')
        expect(context.store.count).toBe(7)
    })

    it('logs snapshot capture failures and runs the action without rolling back', () => {
        const context = createContext({ rollbackAfterFailure: { update: ['__proto__'] } })
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        install(context)

        expect(() => context.store.update(5, true)).toThrow('action failed')
        expect(context.store.count).toBe(5)
        expect(log).toHaveBeenCalledWith(
            expect.stringContaining("Failed to create rollback snapshot for action 'update'"),
            expect.any(TypeError)
        )
    })

    it('preserves both errors for manual restoration failures', async () => {
        const context = createContext({ rollbackAfterFailure: true })
        install(context)
        const restoreError = new Error('patch failed')
        vi.spyOn(context.store, '$patch').mockImplementation(() => { throw restoreError })

        const error = await context.store.$rollbackAfterFailure({ action: 'update' }, [5, true])
            .catch((failure: unknown) => failure)
        expect(error).toBeInstanceOf(AggregateError)
        expect(error.errors).toEqual([expect.objectContaining({ message: 'action failed' }), restoreError])
    })

    it('logs automatic restoration failures while preserving the original error', () => {
        const context = createContext({ rollbackAfterFailure: { update: 'all' } })
        install(context)
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        const restoreError = new Error('patch failed')
        vi.spyOn(context.store, '$patch').mockImplementation(() => { throw restoreError })

        expect(() => context.store.update(5, true)).toThrow('action failed')
        expect(log).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
            errors: [expect.objectContaining({ message: 'action failed' }), restoreError]
        }))
    })

    it('runs callbacks before restoring from a fresh clone, even if one fails', () => {
        const context = createContext({ overrideReset: true })
        install(context)
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        const callback = vi.fn((store, initialState) => {
            expect(store.nested.value).toBe(9)
            expect(initialState.nested.value).toBe(1)
        })
        context.store.$onResetStore?.(() => { throw new Error('callback failed') })
        context.store.$onResetStore?.(callback)

        context.store.nested.value = 9
        context.store.$reset()
        expect(context.store.nested.value).toBe(1)
        expect(callback).toHaveBeenCalledWith(context.store, expect.objectContaining({ nested: { value: 1 } }))
        context.store.nested.value = 9
        context.store.$reset()
        expect(context.store.nested.value).toBe(1)
        expect(callback).toHaveBeenCalledTimes(2)
        expect(log).toHaveBeenCalled()
    })

    it('isolates initial state from mutations by other callbacks and the reset', () => {
        const onReset = vi.fn((_store, initialState) => {
            Reflect.set(initialState.nested, 'value', 99)
        })
        const context = createContext({ overrideReset: true, onReset })
        install(context)
        const callback = vi.fn((_store, initialState) => {
            expect(initialState.nested.value).toBe(1)
            Reflect.set(initialState.nested, 'value', 42)
        })
        context.store.$onResetStore?.(callback)
        context.store.nested.value = 9

        context.store.$reset()
        expect(context.store.nested.value).toBe(1)
        expect(onReset).toHaveBeenCalledWith(context.store, expect.objectContaining({ nested: { value: 99 } }))
        expect(callback).toHaveBeenCalledOnce()
        context.store.$reset()
        expect(context.store.nested.value).toBe(1)
    })

    it('isolates mutable built-in values in callback snapshots', () => {
        const context = createContext({ overrideReset: true })
        context.store.$state.savedMap = new Map([['item', { value: 1 }]])
        context.store.$state.savedDate = new Date('2020-01-01T00:00:00.000Z')
        install(context)
        const verify = vi.fn((_store, initialState) => {
            expect(initialState.savedMap.get('item')).toEqual({ value: 1 })
            expect(initialState.savedDate.getUTCFullYear()).toBe(2020)
        })
        context.store.$onResetStore?.((_store, initialState) => {
            initialState.savedMap.set('item', { value: 99 })
            initialState.savedDate.setUTCFullYear(2030)
        })
        context.store.$onResetStore?.(verify)

        context.store.$reset()
        expect(verify).toHaveBeenCalledOnce()
        expect(context.store.$state.savedMap.get('item')).toEqual({ value: 1 })
        expect(context.store.$state.savedDate.getUTCFullYear()).toBe(2020)
    })

    it('unsubscribes only the requested registration and tolerates repeated cleanup', () => {
        const context = createContext({ overrideReset: true })
        install(context)
        const callback = vi.fn()
        const unsubscribe = context.store.$onResetStore!(callback)
        const unsubscribeOther = context.store.$onResetStore!(callback)
        unsubscribe()
        unsubscribe()
        context.store.$reset()
        expect(callback).toHaveBeenCalledOnce()
        unsubscribeOther()
        context.store.$reset()
        expect(callback).toHaveBeenCalledOnce()
    })

    it('reports asynchronous callback failures without interrupting the reset', async () => {
        const context = createContext({ overrideReset: true })
        install(context)
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        const error = new Error('async callback failed')
        context.store.$onResetStore?.(async () => { throw error })
        context.store.count = 5

        context.store.$reset()
        expect(context.store.count).toBe(0)
        await vi.waitFor(() => expect(log).toHaveBeenCalledWith(expect.stringContaining('reset callbacks'), error))
    })

    it('keeps the original reset when capturing initial state fails', () => {
        const context = createContext({ overrideReset: true })
        context.store.$state.unsupported = () => { }
        const original = context.store.$reset
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        install(context)

        expect(context.store.$reset).toBe(original)
        expect(context.store.$onResetStore).toBeUndefined()
        expect(log).toHaveBeenCalledWith(expect.stringContaining('Failed to capture initial reset state'), expect.any(Error))
    })
})
