import Tracer from '../system/Tracer'
import TraceEventsAdapter from '../system/TraceEventsAdapter'
import TraceGroupState from '../system/TraceGroupState'
import { createEventsRegistry, PLUGIN_EVENTS, STORE_EVENTS, SUBSCRIBER_EVENTS } from 'pinia-plugin-subscription/helpers'
import { createTraceJournal } from '../system/TraceJournal'
import { createTraceListener } from './trace-listener'
import type {
    AddTraceListenerOptions,
    TraceEvent,
    TraceHandler,
    TraceFilterFactoryCriterion,
    TraceFilterFactoryParam,
    TraceListener,
    TraceListenerRemover,
    TraceRegistry,
    TracerOptions,
    TracerRegistryOptions,
} from '../types/trace'
import { isProductionEnvironment } from '../utils/environment'
import { createRedactor } from '../utils/redact'
import type { Event } from 'pinia-plugin-subscription/types'


const noop = () => { }

export function createTracerRegistry(
    { enabled = !isProductionEnvironment(), journal: journalOption = false, redact = false, side }: TracerRegistryOptions = {}
): TraceRegistry {
    const journal = enabled && journalOption
        ? createTraceJournal(journalOption === true ? {} : journalOption)
        : undefined
    const tracerSide = side ?? (typeof window === 'undefined' ? 'server' : 'client')
    const redactor = redact ? createRedactor(redact === true ? true : redact) : undefined
    const eventsRegistry = createEventsRegistry()
    let eventSubscriber: ReturnType<typeof eventsRegistry.createSubscriber> | undefined

    // Shared by reference with every Tracer: it must be mutated in place, never reassigned.
    const listeners: TraceListener[] = []

    const groups = new TraceGroupState()
    const currentGroupId = (scope?: string) => groups.current(scope)
    const adapter = new TraceEventsAdapter(groups, listeners, { journal, redactor, side: tracerSide })

    /**
     * Registers a trace listener and returns its remover.
     * Listeners are evaluated in registration order.
     * @param listenerDef The listener definition or filter criteria for the trace group listener.
     * @param context Also match the plugin's own context events. Defaults to true.
     * @param filterMode The mode to use when creating the listener from the criteria. Defaults to 'every'.
     * @returns A function that removes the registered listener when called.
     */
    function addListener(
        listenerDef: TraceFilterFactoryParam | TraceFilterFactoryCriterion[],
        { context = true, filterMode = 'every' }: AddTraceListenerOptions = {}
    ): TraceListenerRemover {
        if (!enabled) {
            return noop
        }

        const listener = createTraceListener(listenerDef, !!context, filterMode ?? 'every')
        listeners.push(listener)
        connect()

        return () => {
            const index = listeners.indexOf(listener)

            if (index !== -1) {
                listeners.splice(index, 1)
            }
            if (!hasTraceListeners()) { disconnect() }
        }
    }

    /**
     * Adds a trace listener for specific scopes.
     * @param scopes The scopes to listen for.
     * @param context Also match the plugin's own context events. Defaults to true.
     * @returns A function that removes the registered listener when called.
     */
    function addScopesListener(scopes: string[], context = true, handler?: TraceHandler): TraceListenerRemover {
        return addListener(
            { filter: scopes.map(scope => ({ target: 'scope', value: scope })), handler },
            { context, filterMode: 'some' }
        )
    }

    /**
     * Clears all registered trace listeners.
     */
    function clearTraceListeners(): void {
        listeners.length = 0
        if (!journal) { disconnect() }
    }

    /**
     * Checks if there are any registered trace listeners.
     * @returns True if there are registered trace listeners, otherwise false.
     */
    function hasTraceListeners(): boolean {
        return listeners.length > 0 || !!journal
    }

    function disconnect(): void {
        eventSubscriber?.unsubscribe()
        eventSubscriber = undefined
        groups.clear()
    }

    function connect(): void {
        if (!enabled || eventSubscriber || !hasTraceListeners()) { return }
        const eventNames = [
            PLUGIN_EVENTS.EXECUTION.START, PLUGIN_EVENTS.EXECUTION.END, PLUGIN_EVENTS.EXECUTION.ERROR,
            STORE_EVENTS.ACTION_BEFORE, STORE_EVENTS.ACTION_AFTER, STORE_EVENTS.ACTION_ERROR,
            STORE_EVENTS.ACTION_ON_ERROR, STORE_EVENTS.MUTATION, STORE_EVENTS.DISPOSE, SUBSCRIBER_EVENTS.INVOKED
        ]
        eventSubscriber = eventsRegistry.createSubscriber('devtools', [
            { name: 'debug:*', subscribed: event => event.name.startsWith('debug:'), consume: adapter.consume },
            ...eventNames.map(name => ({ name, subscribed: (event: Event) => event.name === name, consume: adapter.consume }))
        ])
    }

    connect()

    return {
        addListener,
        addScopesListener,
        clearTraceListeners,
        disconnect,
        eventsRegistry,
        journal,
        tracerHandler: {
            closeGroup: (payload: TraceEvent) => groups.end(payload),
            createTracer: (source: string, options: TracerOptions = {}) => new Tracer(source, listeners, { currentGroupId, journal, redactor, side: tracerSide, ...options, eventEmitter: eventsRegistry.emitter }),
            hasTraceListeners,
            journal,
            startGroup: (payload: TraceEvent) => groups.start(payload)
        },
        hasTraceListeners
    }
}