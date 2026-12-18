import PluginOrchestrator from "../orchestration/PluginOrchestrator"

import type { PiniaPlugin } from "pinia"
import type { PluginOrchestratorOptions } from "../types/plugin-orchestrator"
import type { StoreSubscriberInterface } from "../types/store-subscriber"
import type { StoreOptions } from "../types/store"

/**
 * Creates a Pinia plugin that manages the specified plugin subscribers.
 *
 * @param subscribers The list of plugin subscribers to be used by the plugin.
 * @param options The options for configuring the plugin subscription.
 * @returns A Pinia plugin that handles the provided subscribers and options.
 */
export function createPlugin(
    subscribers: StoreSubscriberInterface[],
    options?: PluginOrchestratorOptions
): PiniaPlugin {
    const pluginSubscription = new PluginOrchestrator(subscribers, options)

    return pluginSubscription.plugin.bind(pluginSubscription)
}

declare module 'pinia' {
    export interface DefineStoreOptionsBase<S, Store> {
        storeOptions?: StoreOptions
    }
}