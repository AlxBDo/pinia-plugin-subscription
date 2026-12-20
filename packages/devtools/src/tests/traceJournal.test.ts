import { describe, expect, it, vi } from 'vitest'
import { createPinia, defineStore } from 'pinia'
import { createApp, nextTick } from 'vue'
import { createPlugin } from 'pinia-plugin-subscription'
import { createEventPublisher, EnhancedStore } from 'pinia-plugin-subscription/helpers'
import { createTracerRegistry } from '../factories/trace-registry'
import { createTraceJournal } from '../system/TraceJournal'

import type { TraceEvent } from '../types/trace'
import type { EventPublisher } from 'pinia-plugin-subscription/types'

function event(partial: Partial<TraceEvent>): TraceEvent {
    return { label: 'L', level: 'debug', namespace: 'ns', source: 'S', timestamp: 0, ...partial }
}

describe('TraceJournal', () => {
    it('orders events of a store by seq', () => {
        const journal = createTraceJournal()
        journal.append(event({ scope: 'a', seq: 2, side: 'server' }))
        journal.append(event({ scope: 'a', seq: 1 }))
        journal.append(event({ scope: 'b', seq: 3 }))

        expect(journal.getEvents('a').map(e => e.seq)).toEqual([1, 2])
        expect(journal.getScopes()).toEqual(['a', 'b'])
    })

    it('evicts the oldest events beyond the cap and counts them', () => {
        const journal = createTraceJournal({ maxEventsPerStore: 2 })
        for (let seq = 1; seq <= 4; seq++) { journal.append(event({ scope: 'a', seq })) }

        expect(journal.getEvents('a').map(e => e.seq)).toEqual([3, 4])
        expect(journal.getDropped('a')).toBe(2)
    })

    it('keeps context and error events when regular events are evicted', () => {
        const journal = createTraceJournal({ maxEventsPerStore: 1 })
        journal.append(event({ scope: 'a', seq: 1, namespace: 'pluginsubscription:context' }))
        journal.append(event({ scope: 'a', seq: 2, level: 'error' }))
        journal.append(event({ scope: 'a', seq: 3 }))
        journal.append(event({ scope: 'a', seq: 4 }))

        expect(journal.getEvents('a').map(e => e.seq)).toEqual([2, 4])
    })

    it('does not let client events evict server events', () => {
        const journal = createTraceJournal({ maxEventsPerStore: 1 })
        journal.append(event({ scope: 'a', seq: 1, side: 'server' }))
        journal.append(event({ scope: 'a', seq: 2 }))
        journal.append(event({ scope: 'a', seq: 3 }))

        expect(journal.getEvents('a').map(e => e.seq)).toEqual([1, 3])
    })

    it('notifies subscribers, isolates their failures and supports removal', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })
        const journal = createTraceJournal()
        const listener = vi.fn()
        journal.subscribe(() => { throw new Error('boom') })
        const remove = journal.subscribe(listener)

        journal.append(event({ scope: 'a' }))
        remove()
        journal.append(event({ scope: 'a' }))

        expect(listener).toHaveBeenCalledTimes(1)
        expect(errorSpy).toHaveBeenCalled()
        errorSpy.mockRestore()
    })

    it('clears one store or all stores', () => {
        const journal = createTraceJournal()
        journal.append(event({ scope: 'a' }))
        journal.append(event({ scope: 'b' }))

        journal.clear('a')
        expect(journal.getScopes()).toEqual(['b'])
        journal.clear()
        expect(journal.getScopes()).toEqual([])
    })
})

describe('registry journal', () => {
    it('records generic debug events published by a plugin without devtools dependencies', () => {
        const registry = createTracerRegistry({ journal: true, redact: true })
        const pinia = createPinia()
        const store = defineStore('cart', {})(pinia)
        const publisher = createEventPublisher(registry.eventsRegistry, { source: 'plugin', store })
        publisher.emit('debug:plugin:ready', () => ({ ready: true, password: 'secret', label: 'value', namespace: 'value' }))
        expect(registry.journal!.getEvents('cart')).toEqual([
            expect.objectContaining({
                source: 'plugin', namespace: 'plugin:ready', label: 'plugin:ready',
                payload: { ready: true, password: '[REDACTED]', label: 'value', namespace: 'value' }
            })
        ])
        publisher.emit('debug:plugin:list', () => [{ token: 'secret' }])
        expect(registry.journal!.getEvents('cart')[1]).toMatchObject({
            namespace: 'plugin:list', payload: { value: [{ token: '[REDACTED]' }] }
        })
        publisher.emit('debug:plugin:explicit', () => ({
            operation: { kind: 'store:action', action: 'add', sequence: 1 }, groupId: 'cart/custom'
        }))
        expect(registry.journal!.getEvents('cart')[2]?.groupId).toBe('cart/custom')
        const hostile = new Proxy({ token: 'secret' }, { ownKeys() { throw new Error('unreadable') } })
        publisher.emit('debug:plugin:hostile', () => hostile)
        expect(registry.journal!.getEvents('cart')[3]?.payload).toEqual({ __traceRedactionError: 'unreadable' })
        registry.disconnect()
    })

    it('correlates a store-bound generic event with the active action', () => {
        const registry = createTracerRegistry({ journal: true })
        const pinia = createPinia()
        let publisher: EventPublisher | undefined
        pinia.use(createPlugin([{
            name: 'plugin',
            invoke: ({ store }, options) => {
                if (!options?.eventsRegistry) { throw new Error('Missing event registry') }
                publisher = createEventPublisher(options.eventsRegistry, { source: 'plugin', store })
                return true
            }
        }], { eventsRegistry: registry.eventsRegistry }))
        createApp({}).use(pinia)
        const store = defineStore('cart-generic', {
            actions: { add() { publisher?.emit('debug:plugin:add', () => ({ value: 1 })) } }
        })(pinia)

        store.add()
        const events = registry.journal!.getEvents('cart-generic')
        const before = events.find(event => event.namespace.endsWith('store:action:before'))
        expect(events.find(event => event.namespace === 'plugin:add')?.groupId).toBe(before?.groupId)
        expect(before?.groupId).toBeDefined()
        store.$dispose()
        registry.disconnect()
    })

    it('filters and redacts generic error events using their operation and action identifiers', () => {
        const registry = createTracerRegistry({ redact: true })
        const seen: TraceEvent[] = []
        registry.addListener({
            filter: event => event.groupId === 'cart/onAction:add#7' && event.actionId === 'cart#7',
            handler: event => { seen.push(event) }
        }, { context: false })
        const store = defineStore('cart', {})(createPinia())
        class PluginStore extends EnhancedStore {
            fail(error: Error): void {
                this.reportError(this._store, 'debug:plugin:failed', error, () => ({
                    operation: { kind: 'store:action', action: 'add', sequence: 7 },
                    actionId: 'cart#7', token: 'secret'
                }))
            }
        }
        const error = new Error('failed')
        new PluginStore(store, { eventsRegistry: registry.eventsRegistry }).fail(error)

        expect(seen).toHaveLength(1)
        expect(seen[0]).toMatchObject({
            level: 'error', error, namespace: 'plugin:failed', groupId: 'cart/onAction:add#7',
            actionId: 'cart#7', payload: { token: '[REDACTED]' }
        })
        registry.disconnect()
    })

    it('keeps real overlapping actions isolated for stores sharing an id', () => {
        const registry = createTracerRegistry({ journal: true })
        const publishers = new Map<object, EventPublisher>()
        const plugin = createPlugin([{
            name: 'plugin',
            invoke: ({ store }, options) => {
                if (!options?.eventsRegistry) { throw new Error('Missing event registry') }
                publishers.set(store, createEventPublisher(options.eventsRegistry, { source: 'plugin', store }))
                return true
            }
        }], { eventsRegistry: registry.eventsRegistry })
        const firstPinia = createPinia()
        const secondPinia = createPinia()
        firstPinia.use(plugin)
        secondPinia.use(plugin)
        createApp({}).use(firstPinia)
        createApp({}).use(secondPinia)
        let runSecond = () => {}
        const useCart = defineStore('cart', {
            actions: {
                first() { runSecond() },
                second(firstStore: object) {
                    publishers.get(firstStore)?.emit('debug:plugin:first')
                    publishers.get(this)?.emit('debug:plugin:second')
                }
            }
        })
        const first = useCart(firstPinia)
        const second = useCart(secondPinia)
        runSecond = () => second.second(first)
        first.first()

        const events = registry.journal!.getEvents('cart')
        const firstGroup = events.find(event => event.namespace.endsWith('store:action:before') && event.payload?.action === 'first')?.groupId
        const secondGroup = events.find(event => event.namespace.endsWith('store:action:before') && event.payload?.action === 'second')?.groupId
        expect(firstGroup).toBeDefined()
        expect(secondGroup).toBeDefined()
        expect(firstGroup).not.toBe(secondGroup)
        expect(events.find(event => event.namespace === 'plugin:first')?.groupId).toBe(firstGroup)
        expect(events.find(event => event.namespace === 'plugin:second')?.groupId).toBe(secondGroup)
        first.$dispose()
        second.$dispose()
        registry.disconnect()
    })

    it('is undefined unless enabled, and when the registry is disabled', () => {
        expect(createTracerRegistry().journal).toBeUndefined()
        expect(createTracerRegistry({ enabled: false, journal: true }).journal).toBeUndefined()
    })

    it('records events without any listener, with seq, side and lifted actionId', () => {
        const registry = createTracerRegistry({ journal: true, side: 'server', redact: true })
        const tracer = registry.tracerHandler.createTracer('Store')

        tracer.debug('Label', 'ns', { actionId: 'cart#1', password: 'x', value: 1 }, 'cart')
        tracer.debug('Second', 'ns', undefined, 'cart')

        const [first, second] = registry.journal!.getEvents('cart')
        expect(first).toMatchObject({ actionId: 'cart#1', seq: 1, side: 'server', payload: { password: '[REDACTED]', value: 1 } })
        expect(first!.payload).not.toHaveProperty('actionId')
        expect(second!.seq).toBe(2)
        expect(registry.tracerHandler.hasTraceListeners?.()).toBe(true)
    })

    it('still reports unhandled errors on the console while recording them', () => {
        const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => { })
        const registry = createTracerRegistry({ journal: true })

        registry.tracerHandler.createTracer('Store').error('Failed', 'ns', new Error('x'), undefined, 'cart')

        expect(registry.journal!.getEvents('cart')).toHaveLength(1)
        expect(errorSpy).toHaveBeenCalledWith('Unhandled error trace event:', expect.any(Error))
        errorSpy.mockRestore()
    })

    it('correlates the events of one action and keeps the store context', () => {
        const registry = createTracerRegistry({ journal: true })
        const pinia = createPinia()
        pinia.use(createPlugin(
            [{ name: 'sub', invoke: () => true, storeOnActionSubscription: ({ store }) => ({ store, callback: () => {} }) }],
            { eventsRegistry: registry.eventsRegistry }
        ))
        createApp({}).use(pinia)
        const store = defineStore('cart', { actions: { add() {} } })(pinia)
        expect(registry.journal!.getEvents('cart').some(e => e.namespace.endsWith(':context'))).toBe(true)
        expect(registry.journal!.getEvents('cart').find(e => e.namespace.endsWith(':context'))?.groupId).toBe('cart/plugin')

        store.add()
        const actionEvents = registry.journal!.getEvents('cart').filter(e => e.actionId)
        expect(actionEvents.length).toBeGreaterThan(0)
        expect(new Set(actionEvents.map(e => e.actionId)).size).toBe(1)
        const groupTrace = actionEvents.find(event => event.label === 'PluginOrchestrator:store:onAction:add')
        expect(groupTrace?.payload).toBeDefined()
        expect(groupTrace?.payload).not.toHaveProperty('emitTrace')
        store.$dispose()
        registry.disconnect()
    })

    it('keeps externally requested silent groups correlated without a group trace', () => {
        const registry = createTracerRegistry({ journal: true })
        const emit = registry.eventsRegistry.emitter.emitEvent.bind(registry.eventsRegistry.emitter)
        emit({ name: 'debug:group:start', scope: 'cart', instanceId: 'instance',
            payload: () => ({ groupId: 'cart/group', emitTrace: false }) })
        emit({ name: 'debug:check', scope: 'cart', instanceId: 'instance',
            payload: () => ({ label: 'check', namespace: 'check' }) })

        expect(registry.journal!.getEvents('cart')).toEqual([
            expect.objectContaining({ label: 'check', groupId: 'cart/group' })
        ])
        registry.disconnect()
    })

    it('keeps concurrent store instances separate while following action lifecycle events', () => {
        const registry = createTracerRegistry({ journal: true })
        const emit = registry.eventsRegistry.emitter.emitEvent.bind(registry.eventsRegistry.emitter)
        const actionGroup = 'cart/onAction:add#1'
        emit({ name: 'store:action:before', scope: 'cart', instanceId: 'first',
            payload: () => ({ actionId: 'cart#1', groupId: actionGroup }) })
        emit({ name: 'plugin:execution:start', scope: 'cart', instanceId: 'second',
            payload: () => ({ groupId: 'cart/plugin' }) })
        emit({ name: 'debug:first', scope: 'cart', instanceId: 'first', source: 'First',
            payload: () => ({ label: 'first', namespace: 'first' }) })
        emit({ name: 'debug:second', scope: 'cart', instanceId: 'second', source: 'Second',
            payload: () => ({ label: 'second', namespace: 'second' }) })
        emit({ name: 'store:action:after', scope: 'cart', instanceId: 'first',
            payload: () => ({ actionId: 'cart#1', groupId: `${actionGroup}/after` }) })
        emit({ name: 'debug:after', scope: 'cart', instanceId: 'first', source: 'First',
            payload: () => ({ label: 'after', namespace: 'after' }) })

        const events = registry.journal!.getEvents('cart')
        expect(events.find(event => event.label === 'first')?.groupId).toBe(actionGroup)
        expect(events.find(event => event.label === 'second')?.groupId).toBe('cart/plugin')
        expect(events.find(event => event.label === 'after')?.groupId).toBeUndefined()
        expect(events.find(event => event.namespace.endsWith('action:after'))?.actionId).toBe('cart#1')
    })

    it.each(['debug-first', 'action-first'])('keeps a group open until both lifecycles end (%s)', order => {
        const registry = createTracerRegistry({ journal: true })
        const emit = registry.eventsRegistry.emitter.emitEvent.bind(registry.eventsRegistry.emitter)
        const base = { scope: 'cart', instanceId: 'instance', payload: () => ({ groupId: 'cart/action' }) }
        emit({ ...base, name: 'debug:group:start' })
        emit({ ...base, name: 'store:action:before' })
        const endDebug = () => emit({ ...base, name: 'debug:group:end' })
        const endAction = () => emit({ ...base, name: 'store:action:after',
            payload: () => ({ groupId: 'cart/action/after' }) })
        const debug = (label: string) => emit({ ...base, name: `debug:${label}`,
            payload: () => ({ label, namespace: label }) })

        if (order === 'debug-first') { endDebug() } else { endAction() }
        debug('pending')
        if (order === 'debug-first') { endAction() } else { endDebug() }
        debug('finished')

        const events = registry.journal!.getEvents('cart')
        expect(events.find(event => event.label === 'pending')?.groupId).toBe('cart/action')
        expect(events.find(event => event.label === 'finished')?.groupId).toBeUndefined()
        registry.disconnect()
    })

    it('clears only the disposed instance correlation state', () => {
        const registry = createTracerRegistry({ journal: true })
        const emit = registry.eventsRegistry.emitter.emitEvent.bind(registry.eventsRegistry.emitter)
        for (const instanceId of ['first', 'second']) {
            emit({ name: 'plugin:execution:start', scope: 'cart', instanceId,
                payload: () => ({ groupId: `${instanceId}/group` }) })
        }
        emit({ name: 'store:dispose', scope: 'cart', instanceId: 'first' })
        for (const instanceId of ['first', 'second']) {
            emit({ name: 'debug:check', scope: 'cart', instanceId,
                payload: () => ({ label: instanceId, namespace: 'check' }) })
        }
        const events = registry.journal!.getEvents('cart')
        expect(events.find(event => event.label === 'first')?.groupId).toBeUndefined()
        expect(events.find(event => event.label === 'second')?.groupId).toBe('second/group')
        registry.disconnect()
    })

    it('records action and mutation events without subscriber hook callbacks', async () => {
        const registry = createTracerRegistry({ journal: true })
        const pinia = createPinia()
        pinia.use(createPlugin([{ name: 'noop', invoke: () => true }], { eventsRegistry: registry.eventsRegistry }))
        createApp({}).use(pinia)
        const store = defineStore('cart-lifecycle', {
            state: () => ({ count: 0 }),
            actions: {
                increment() { this.count++ },
                fail() { throw new Error('action failed') }
            }
        })(pinia)

        store.increment()
        await nextTick()
        const events = registry.journal!.getEvents('cart-lifecycle')
        const before = events.find(event => event.namespace.endsWith('store:action:before'))
        const after = events.find(event => event.namespace.endsWith('store:action:after'))
        expect(before?.actionId).toBeDefined()
        expect(after?.actionId).toBe(before?.actionId)
        expect(after?.groupId).toBe(`${before?.groupId}/after`)
        expect(events.some(event => event.namespace.endsWith('store:mutation'))).toBe(true)
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
            expect(() => store.fail()).toThrow('action failed')
            expect(registry.journal!.getEvents('cart-lifecycle')).toEqual(expect.arrayContaining([
                expect.objectContaining({ level: 'error', namespace: 'pluginorchestrator:store:action:onError' })
            ]))
            expect(log).not.toHaveBeenCalled()
        } finally {
            log.mockRestore()
        }
        store.$dispose()
        registry.disconnect()
    })

    it('attaches the events emitted inside open groups to the innermost one', () => {
        const registry = createTracerRegistry({ journal: true })
        const { createTracer, startGroup, closeGroup } = registry.tracerHandler
        const tracer = createTracer('Store')
        const action = { groupId: 'cart/onAction:add#1', scope: 'cart' } as TraceEvent
        const after = { groupId: 'cart/onAction:add#1/after', scope: 'cart' } as TraceEvent

        startGroup(action)
        tracer.debug('in action', 'ns', undefined, 'cart')
        startGroup(after)
        tracer.debug('in after', 'ns', { value: 1 }, 'cart')
        closeGroup(after)
        tracer.debug('back in action', 'ns', undefined, 'cart')
        closeGroup(action)
        tracer.debug('outside', 'ns', undefined, 'cart')

        const events = registry.journal!.getEvents('cart')
        expect(events.map(e => e.groupId)).toEqual([
            'cart/onAction:add#1', 'cart/onAction:add#1/after', 'cart/onAction:add#1', undefined
        ])
        expect(events[1]!.payload).toEqual({ value: 1 })
    })

    it('lifts an explicit groupId out of the payload', () => {
        const registry = createTracerRegistry({ journal: true })

        registry.tracerHandler.createTracer('Store').debug('L', 'ns', { groupId: 'cart/custom', a: 1 }, 'cart')

        const [first] = registry.journal!.getEvents('cart')
        expect(first).toMatchObject({ groupId: 'cart/custom', payload: { a: 1 } })
        expect(first!.payload).not.toHaveProperty('groupId')
    })
})
