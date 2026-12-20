import type { Store } from "pinia"
import type { EventDetails, EventPayloadFactory } from "./events"
import type { Operation } from "./operation"

/** Reports events on behalf of the owning `PluginOrchestrator`. */
export interface EventReporter {
    emit(store: Store, name: string, payload?: EventDetails): void
    reportError(store: Store, name: string, error: unknown, payload?: EventDetails): void
    operation(action: 'start' | 'end', store: Store, operation: Operation, payload?: EventDetails): void
}

/** Store events API of the owning `PluginOrchestrator`. */
export interface StoreEventsGateway {
    emit(store: Store, event: string, payload?: EventPayloadFactory): void
    hasEventSubscription(store: Store, eventName: string): boolean
}
