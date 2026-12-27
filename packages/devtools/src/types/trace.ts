import type { AnyObject, EventRegistry } from 'pinia-plugin-subscription/types'
import type {
    TraceEvent,
    TraceEventMetadata,
    TraceHandler,
    TraceSide,
    Tracer,
    TracerHandler as CoreTracerHandler
} from './core-trace'

export type {
    TraceEvent,
    TraceEventMetadata,
    TraceHandler,
    TraceLevel,
    TracePayload,
    TraceSide
} from './core-trace'

export interface AddTraceListenerOptions {
    context?: boolean
    filterMode?: TraceListenerFilterMode
}

export interface TraceJournalOptions {
    /**
     * Maximum number of events kept per store and per side. The oldest ones are evicted first,
     * except context and error events, which are kept separately under the same cap. Defaults to `1000`.
     */
    maxEventsPerStore?: number
}

export interface ToSerializableOptions {
    /** Maximum nesting depth. Defaults to `5`. */
    maxDepth?: number
    /** Maximum entries kept per object or array. Defaults to `100`. */
    maxEntries?: number
    /** Maximum number of objects visited. Defaults to `2000`. */
    maxNodes?: number
}

/** JSON-safe copy of a journal, to carry server traces to the browser. */
export interface TraceJournalSnapshot {
    events: TraceEvent[]
    version: 1
}

export type TraceJournalListener = (event: TraceEvent) => void
export type TracePayloadResolver = () => AnyObject | undefined

/**
 * Ordered record of every trace event of a registry, grouped by store, readable at any time
 * and independent of console listeners.
 */
export interface TraceJournal {
    append: (event: TraceEvent, payloadResolver?: TracePayloadResolver) => void
    /** Clears the events of a store, or of every store when `scope` is omitted. */
    clear: (scope?: string) => void
    /** Number of events evicted from a store because of the size cap. */
    getDropped: (scope: string) => number
    /** Events of a store ordered by `seq`. */
    getEvents: (scope: string) => TraceEvent[]
    /** Resolves a refreshed, redacted context payload when available, otherwise returns the recorded payload. */
    resolvePayload?: (event: TraceEvent) => AnyObject | undefined
    /**
     * Replaces the events imported earlier with those of a snapshot produced by `serialize()`, typically on the server.
     * Unknown or malformed entries are skipped. Imported events are marked `side: 'server'` and ordered before local ones.
     * @returns The number of events imported.
     */
    import: (snapshot: unknown) => number
    /** Identifiers of the stores that have events. Events without scope are grouped under `journalGlobalScope`. */
    getScopes: () => string[]
    /** JSON-safe, size-bounded copy of every event: payloads and errors are converted with `toSerializable`. */
    serialize: () => TraceJournalSnapshot
    /** Next sequence number to assign to an event. */
    nextSeq: () => number
    /** Calls `listener` for every appended event. Returns a function removing it. */
    subscribe: (listener: TraceJournalListener) => TraceListenerRemover
}

type TraceFilterCriterionComparator = 'equals' | 'contains' | 'startsWith' | 'endsWith'

export interface TraceFilterCriterion {
    comparator: TraceFilterCriterionComparator
    target: keyof TraceEventMetadata
    value: string
}

export interface TraceFilterFactoryCriterion extends Omit<TraceFilterCriterion, 'comparator'> {
    comparator?: TraceFilterCriterionComparator
}

export type TraceFilterFactoryParam = {
    handler?: TraceHandler
    filter: TraceFilter | TraceFilterFactoryCriterion[]
}

/**
 * Determines whether a trace event should be delivered to a listener.
 * @param event The metadata of the trace event.
 * @returns `true` if the event should be delivered to the listener, otherwise `false`.
 */
export type TraceFilter = (event: TraceEventMetadata) => boolean

export interface TraceListener {
    /** Evaluated on every event; return `true` to receive it. */
    filter: TraceFilter

    /** Handles the trace event when it passes the filter. */
    handler: TraceHandler
}

export type TraceListenerFilterMode = 'every' | 'some'

/** Removes a previously registered listener. */
export type TraceListenerRemover = () => void

export type TraceRegistry = {
    /** Event bus shared with the plugin. */
    eventsRegistry: EventRegistry
    /** Disconnects the registry from its event bus. */
    disconnect: () => void
    /**
     * Registers a trace listener and returns its remover.
     * Listeners are evaluated in registration order.
     * @param listenerDef The listener definition or filter criteria.
     * @param options Context and filter mode options.
     * @returns A function that removes the registered listener when called.
     */
    addListener: (
        listenerDef: TraceFilterFactoryParam | TraceFilterFactoryCriterion[],
        options?: AddTraceListenerOptions
    ) => TraceListenerRemover

    /**
     * Registers a listener for the specified scopes and returns its remover.
     * @param scopes The scopes to listen for.
     * @param context Whether to also match the plugin's own context events. Defaults to true.
     * @param handler Receives the matching events.
     * @returns A function that removes the registered listener when called.
     */
    addScopesListener: (scopes: string[], context?: boolean, handler?: TraceHandler) => TraceListenerRemover

    /**
     * Clears all registered trace listeners.
     */
    clearTraceListeners: () => void

    /**
     * Checks if there are any registered trace listeners.
     * @returns True if there are registered trace listeners, otherwise false.
     */
    hasTraceListeners: () => boolean

    /** Journal of every emitted event. Only defined when the `journal` registry option is enabled. */
    journal?: TraceJournal

    /** Creates custom tracers and manages groups within this registry. */
    tracerHandler: TracerHandler
}

/** Tracer handler of a registry, plus the journal read by the panel. */
export interface TracerHandler extends CoreTracerHandler {
    /**
     * Creates a new tracer instance.
     * @param source The source of the tracer, usually the class name.
     * @param options Optional tracer options.
     */
    createTracer: (source: string, options?: TracerOptions) => Tracer
    /** Journal exposed by registry-backed handlers, used to mount the in-page panel. */
    journal?: TraceJournal
}

export interface TraceRedactOptions {
    /** Replaces the default key list instead of extending it when `false`. Defaults to `true`. */
    includeDefaults?: boolean
    /** Additional keys to mask: strings match exactly (case-insensitive), regular expressions match anywhere in the key. */
    keys?: Array<string | RegExp>
    /** Value substituted for masked values. Defaults to `[REDACTED]`. */
    replacement?: string
}

export interface TracerRegistryOptions {
    /**
     * Records every event of every store in `registry.journal`, whether a listener matches it or not.
     * Opt-in: `true` uses the default size cap, an object customizes it. Ignored when `enabled` is `false`.
     */
    journal?: boolean | TraceJournalOptions
    /** Environment reported on events. Defaults to `server` when `window` is undefined, `client` otherwise. */
    side?: TraceSide

    /**
     * Whether listeners can be registered. When `false`, `addListener()` is a no-op and tracing stays inactive.
     * Defaults to `false` in production builds (`process.env.NODE_ENV === 'production'`), `true` otherwise.
     */
    enabled?: boolean
    /**
     * Masks sensitive values (passwords, tokens, secrets...) of event payloads before they reach any listener.
     * Opt-in: `true` uses the default key list, an object customizes it. Redaction works on a copy.
     */
    redact?: boolean | TraceRedactOptions
}

export interface TracerOptions {
    /** Correlation supplied by an observed event. */
    correlation?: Pick<TraceEventMetadata, 'actionId' | 'groupId'>
    /** Optional event emitter used to publish custom diagnostics. */
    eventEmitter?: EventRegistry['emitter']
    /** Whether unhandled error traces are reported to the console. Defaults to true. */
    reportUnhandledErrors?: boolean
    /** Store instance identifier for scoped event delivery. */
    instanceId?: string
    /** Returns the innermost open group of a scope, attached to events emitted without an explicit `groupId`. */
    currentGroupId?: (scope?: string) => string | undefined
    journal?: TraceJournal
    side?: TraceSide
    /** Transforms the resolved payload before it is delivered to listeners. */
    redactor?: (payload: AnyObject) => AnyObject
    scope?: string
}
