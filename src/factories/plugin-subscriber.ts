import type { StoreSubscriberInterface, StoreSubscriberInvoke } from "../types/store-subscriber";


/**
 * Creates a new plugin subscriber with the given name, invoke function, and optional properties.
 * @param name - plugin name.
 * @param invoke - function to invoke for the plugin subscriber.
 * @param optionalProps - optional additional properties for the plugin subscriber.
 * @param {Function} optionalProps.afterHydration
 * @param {PluginExecutionOptions} optionalProps.execution
 * @param {Function} optionalProps.hydrate
 * @param {PluginHydrationScheduler} optionalProps.hydrationScheduler
 * @param {StoreOnActionSubscription} optionalProps.storeOnActionSubscription
 * @param {StoreMutationSubscription} optionalProps.storeMutationSubscription
 * @param {PluginSubscriptions} optionalProps.subscriptions
 * @param 
 * @returns A new plugin subscriber object.
 */
export function createPluginSubscriber(
    name: string,
    invoke: StoreSubscriberInvoke,
    optionalProps?: Omit<StoreSubscriberInterface, "name" | "invoke">
): StoreSubscriberInterface {
    return {
        name,
        invoke,
        ...optionalProps,
    };
}