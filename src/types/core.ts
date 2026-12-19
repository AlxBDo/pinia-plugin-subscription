import type { Store } from "pinia"
import type { DebugPayload, EventPayloadFactory } from "./events"

/** Reports diagnostic events on behalf of the owning `PluginOrchestrator`. */
export interface TraceReporter {
    trace(label: string, scope?: string, payload?: DebugPayload): void
    traceError(label: string, error: unknown, scope?: string, payload?: DebugPayload): void
    group(action: 'start' | 'end', store: Store, payload: DebugPayload, label?: string): void
}

/** Store events API of the owning `PluginOrchestrator`. */
export interface StoreEventsGateway {
    emit(store: Store, event: string, payload?: EventPayloadFactory): void
    hasEventSubscription(store: Store, eventName: string): boolean
}
