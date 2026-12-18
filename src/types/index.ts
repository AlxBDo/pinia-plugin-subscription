import type { Store as PiniaStore } from 'pinia'

import type { StoreSubscriberInterface } from './store-subscriber'
import type { StoreOptions } from './store'

/**
 * Centralized extension point for per-store plugin options.
 *
 * Subscriber plugins MUST NOT redeclare pinia's `DefineStoreOptionsBase`:
 * merging a `storeOptions` property with a different (even compatible) type
 * raises TS2717 in consumer code. Instead, they augment this interface via
 * `declare module 'pinia-plugin-subscription/types'`, which merges safely as
 * long as each plugin declares its own optional keys.
 */
export interface StoreOptionsExtensions { } // eslint-disable-line @typescript-eslint/no-empty-object-type

export interface AnyObject {
    [key: number | string | symbol]: any
}

export type {
    TraceEvent,
    TraceEventMetadata,
    TraceHandler,
    TraceLevel,
    TracePayload,
    TraceSide,
    Tracer,
    TracerHandler
} from './trace'

export type {
    CustomStore,
    DefineAStoreSetupContext,
    DefineAStoreSetupExtensions,
    EmptyExtensions,
    StatePropertyValue,
    StoreOptions,
    StoreOptionsPropertyValue
} from './store'
export type {
    EnhancedStoreOptions,
    PluginStoreOptions,
} from './enhanced-store'
export type { PluginOptions } from './plugin'
export type {
    PluginOrchestrator,
    PluginOrchestratorOptions,
    PluginSubscriptions,
} from './plugin-orchestrator'
export type {
    PluginExecutionEnvironment,
    PluginExecutionOptions,
    PluginHydrationScheduler,
    PluginHydrationTiming,
    PluginRuntimeEnvironment,
    StoreSubscriberInvoke,
} from './store-subscriber'
export type {
    NativePiniaSubscription,
    NativePiniaSubscriptionReturn,
    StoreMutationSubscription,
    StoreMutationSubscriptionCallback,
    StoreMutationSubscriptionReturn,
    StoreOnActionCallbackParameters,
    StoreOnActionSubscription,
    StoreOnActionSubscriptionCallback,
    StoreOnActionSubscriptionReturn,
} from './store-hooks'

export type { StoreSubscriberInterface }

export interface PluginOrchestratorDefinition {
    stores?: PiniaStore[]
    subscription: StoreSubscriberInterface
    subscriptionOptions?: StoreOptions
}
