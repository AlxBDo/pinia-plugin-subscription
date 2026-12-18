import { getStoreInstanceKeyPrefix, getStoreInstanceScopedKey } from "../utils/store"

import type { Store } from "pinia"
import type { AnyObject } from "../types"
import type {
    StoreMutationSubscriptionCallback,
    StoreOnActionAfterCallbackParameter,
    StoreOnActionSubscriptionCallback
} from "../types/store-hooks"

export interface StoreCleanupHandlers {
    onDispose: (store: Store) => void
    onError: (error: unknown, store: Store) => void
}

/** Holds the per-store onAction/onMutation subscriptions and the per-action after/onError callbacks. */
export default class StoreHooksRegistry {
    private _disposedStores = new WeakSet<Store>()
    private _storesRegistry: Map<Store, Map<string, unknown>> = new Map()

    addOnActionAfterCallback(actionName: string, store: Store, callback: StoreOnActionAfterCallbackParameter): void {
        const storageKey = getStoreInstanceScopedKey(actionName, store)
        const callbacksByAction = this._storesRegistry.get(store)!.get('afterCallbacks') as Map<
            string,
            StoreOnActionAfterCallbackParameter[]
        >
        const callbacks = callbacksByAction.get(storageKey) ?? []
        callbacks.push(callback)
        callbacksByAction.set(storageKey, callbacks)
    }

    addOnActionOnErrorCallback(actionName: string, store: Store, callback: (error: unknown) => void): void {
        const storageKey = getStoreInstanceScopedKey(actionName, store)
        const callbacksByAction = this._storesRegistry.get(store)!.get('errorCallbacks') as Map<
            string,
            Array<(error: unknown) => void>
        >
        const callbacks = callbacksByAction.get(storageKey) ?? []
        callbacks.push(callback)
        callbacksByAction.set(storageKey, callbacks)
    }

    addOnActionSubscription(store: Store, callback: StoreOnActionSubscriptionCallback, subscriberName: string): void {
        this.getOnActionSubscriptions(store)?.add(callback)
            ; (this._storesRegistry.get(store)?.get('onActionTraces') as string[])?.push(subscriberName)
    }

    addMutationSubscription(store: Store, callback: StoreMutationSubscriptionCallback, subscriberName: string): void {
        this.getMutationSubscriptions(store)?.add(callback)
            ; (this._storesRegistry.get(store)?.get('mutationTraces') as string[])?.push(subscriberName)
    }

    clearOnActionCallbacks(storageKey: string, store: Store): void {
        ; (this._storesRegistry
            .get(store)
            ?.get('afterCallbacks') as Map<string, StoreOnActionAfterCallbackParameter[]> | undefined)?.delete(storageKey);
        ; (this._storesRegistry
            .get(store)
            ?.get('errorCallbacks') as Map<string, Array<(error: unknown) => void>> | undefined)?.delete(storageKey)
    }

    clearStore(store: Store): void {
        ; (this._storesRegistry.get(store)?.get('mutationUnsubscribes') as () => void)?.()
        this._storesRegistry.delete(store)
    }

    getMutationSubscriptions(store: Store): Set<StoreMutationSubscriptionCallback> | undefined {
        return this._storesRegistry.get(store)?.get('mutationSubscriptions') as Set<StoreMutationSubscriptionCallback> | undefined
    }

    getOnActionAfterCallbacks(storageKey: string, store: Store): StoreOnActionAfterCallbackParameter[] | undefined {
        return (
            this._storesRegistry.get(store)?.get('afterCallbacks') as Map<string, StoreOnActionAfterCallbackParameter[]>
        )?.get(storageKey)
    }

    getOnActionOnErrorCallbacks(storageKey: string, store: Store): Array<(error: unknown) => void> | undefined {
        return (
            this._storesRegistry.get(store)?.get('errorCallbacks') as Map<string, Array<(error: unknown) => void>>
        )?.get(storageKey)
    }

    getOnActionSubscriptions(store: Store): Set<StoreOnActionSubscriptionCallback> | undefined {
        return this._storesRegistry.get(store)?.get('onActionSubscriptions') as Set<StoreOnActionSubscriptionCallback> | undefined
    }

    hasMutationUnsubscribe(store: Store): boolean {
        return !!this._storesRegistry.get(store)?.get('mutationUnsubscribes')
    }

    initStoreRegistry(store: Store): void {
        if (!this._storesRegistry.has(store)) {
            const storeRegistry = new Map()
            const afterCallbacksMap: Map<string, StoreOnActionAfterCallbackParameter[]> = new Map()
            storeRegistry.set('afterCallbacks', afterCallbacksMap)
            const errorCallbacksMap: Map<string, Array<(error: unknown) => void>> = new Map()
            storeRegistry.set('errorCallbacks', errorCallbacksMap)
            const mutationSubscriptionsSet: Set<StoreMutationSubscriptionCallback> = new Set()
            storeRegistry.set('mutationSubscriptions', mutationSubscriptionsSet)
            const mutationTracesArray: string[] = []
            storeRegistry.set('mutationTraces', mutationTracesArray)
            storeRegistry.set('onActionStore', false)
            storeRegistry.set('onActionSubscriptions', new Set<StoreOnActionSubscriptionCallback>())
            const onActionTraces: string[] = []
            storeRegistry.set('onActionTraces', onActionTraces)

            this._storesRegistry.set(store, storeRegistry)
        }
    }

    isDisposed(store: Store): boolean {
        return this._disposedStores.has(store)
    }

    isOnActionHooked(store: Store): boolean {
        return !!this._storesRegistry.get(store)?.get('onActionStore')
    }

    markOnActionHooked(store: Store): void {
        this._storesRegistry.get(store)?.set('onActionStore', true)
    }

    /** Registers the names of the subscribers that subscribed to the store hooks, for tracing. */
    setTraces(store: Store, traces: { onAction: string[], onMutation: string[] }): void {
        this._storesRegistry.get(store)?.set('onActionTraces', traces.onAction)
        this._storesRegistry.get(store)?.set('mutationTraces', traces.onMutation)
    }

    setMutationUnsubscribe(store: Store, unsubscribe: () => void): void {
        this._storesRegistry.get(store)?.set('mutationUnsubscribes', unsubscribe)
    }

    /** Wraps `store.$dispose` (once per store) to release the registry entries of the store. */
    registerStoreCleanup(store: Store, { onDispose, onError }: StoreCleanupHandlers): void {
        if (typeof store.$dispose !== 'function') {
            return
        }

        const dispose = store.$dispose.bind(store)
        const scopedStore = store as AnyObject

        if (scopedStore.__piniaPluginSubscriptionDisposed) {
            return
        }

        scopedStore.__piniaPluginSubscriptionDisposed = true
        store.$dispose = () => {
            try {
                this._disposedStores.add(store)
                this.clearStore(store)
                onDispose(store)
            } catch (error) {
                onError(error, store)
            }
            return dispose()
        }
    }
}
