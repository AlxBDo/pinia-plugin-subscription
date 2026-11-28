import { registerInstance } from "./id"
import type {
    Store,
    _ExtractActionsFromSetupStore,
    _ExtractGettersFromSetupStore,
    _ExtractStateFromSetupStore,
    _GettersTree
} from "pinia"


const deniedFirstChar = new Set<string>(['_', '$'])

/**
 * Check if a property has a denied first character : ['_', '$'].
 * @param property The property name to check.
 * @returns True if the property has a denied first character, false otherwise.
 */
export function hasDeniedFirstChar(property: string): boolean {
    return deniedFirstChar.has(property[0] as string)
}

/**
 * Get the unique ID assigned to a store instance.
 * @param store The store instance to get the unique ID for.
 * @returns The unique ID of the store instance.
 */
export function getStoreInstanceId(store: Store) {
    return registerInstance(store.$id, store);
}

/**
 * Get the storage key for a given action and store combination.
 * @param actionName The name of the action.
 * @param store The Pinia store instance.
 * @returns The storage key for the action and store combination.
 */
export function getActionStoreKey(actionName: string, store: Store): string {
    return getStoreScopedKey(actionName, store)
}

export function getStoreKeyPrefix(store: Pick<Store, '$id'>): string {
    const storeId = String(store.$id)
    return `${storeId.length}:${storeId}:`
}

export function getStoreScopedKey(value: string, store: Pick<Store, '$id'>): string {
    return `${getStoreKeyPrefix(store)}${value.length}:${value}`
}

export function getStoreInstanceKeyPrefix(store: Store): string {
    return getStoreKeyPrefix({ $id: getStoreInstanceId(store) })
}

export function getStoreInstanceScopedKey(value: string, store: Store): string {
    return `${getStoreInstanceKeyPrefix(store)}${value.length}:${value}`
}