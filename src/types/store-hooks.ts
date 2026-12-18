import type { PiniaPluginContext, StateTree, Store, SubscriptionCallbackMutation } from "pinia"

/**
 * Return type for native Pinia subscriptions.
 * @template Callback - The type of the callback function for the subscription.
 */
export interface NativePiniaSubscriptionReturn<Callback> {
    /**
     * The store associated with the subscription.
     * @type {Store}
     */
    store: Store

    /**
     * The callback function for the subscription.
     * @type {Callback}
     */
    callback: Callback
}

export type StoreOnActionAfterCallbackParameter = (callback: (result?: unknown) => void) => void
export type StoreOnActionOnErrorCallbackParameter = (callback: (error: unknown) => void) => void

export interface StoreOnActionCallbackParameters {
    /**
     * Callback to be executed after the action is completed.
     * @type {StoreOnActionAfterCallbackParameter}
     */
    after: StoreOnActionAfterCallbackParameter

    /**
     * The arguments passed to the action.
     * @type {any[] | object}
     */
    args: any[] | object

    /**
     * The name of the action being subscribed to.
     * @type {string}
     */
    name: string

    /**
     * Callback to be executed if an error occurs during the action.
     * @type {StoreOnActionOnErrorCallbackParameter}
     */
    onError: StoreOnActionOnErrorCallbackParameter
}

export type NativePiniaSubscription<Callback> = () => NativePiniaSubscriptionReturn<Callback>

export type StoreOnActionSubscriptionCallback = (params: StoreOnActionCallbackParameters) => void

export type StoreOnActionSubscriptionReturn = NativePiniaSubscriptionReturn<StoreOnActionSubscriptionCallback>

export type StoreOnActionSubscription = (context: PiniaPluginContext) => StoreOnActionSubscriptionReturn

export type StoreMutationSubscriptionCallback = (mutation: SubscriptionCallbackMutation<StateTree>) => void | Promise<void>
export type StoreMutationSubscriptionReturn = NativePiniaSubscriptionReturn<StoreMutationSubscriptionCallback>

export type StoreMutationSubscription = NativePiniaSubscription<StoreMutationSubscriptionCallback>
