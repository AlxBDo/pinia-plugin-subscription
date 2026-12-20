import { getStoreInstanceScopedKey } from "../utils/store"
import { STORE } from "../dictionaries/plugin-subscription-event"

import type { StateTree, Store, SubscriptionCallbackMutation } from "pinia"
import type { StoreEventsGateway, EventReporter } from "../types/orchestration-events"
import type StoreHooksRegistry from "./StoreHooksRegistry"
import type OperationLifecycle from "../orchestration/OperationLifecycle"
import type { Operation } from "../types/operation"

/** Hooks the stores `$onAction` / `$subscribe` and dispatches registered callbacks. */
export default class StoreHooksBinder {
    private _events: StoreEventsGateway
    private _operations: OperationLifecycle
    private _registry: StoreHooksRegistry
    private _reporter: EventReporter

    constructor(
        registry: StoreHooksRegistry,
        operations: OperationLifecycle,
        events: StoreEventsGateway,
        reporter: EventReporter
    ) {
        this._registry = registry
        this._operations = operations
        this._events = events
        this._reporter = reporter
    }

    /** Subscribes once to the store `$subscribe` hook and dispatches mutations to the registered callbacks. */
    hookStoreMutations(store: Store): void {
        if (this._registry.hasMutationUnsubscribe(store) || typeof store.$subscribe !== 'function') {
            return
        }

        const unsubscribe = store.$subscribe(async (mutation: SubscriptionCallbackMutation<StateTree>) => {
            const callbacks = this._registry.getMutationSubscriptions(store)
            if (!callbacks?.size && !this._events.hasEventSubscription(store, STORE.MUTATION)) {
                return
            }

            const operation: Operation = { kind: 'store:mutation', sequence: this._operations.nextSeq() }
            this._operations.start(operation, store, () => ({ mutation }))
            this._events.emit(store, STORE.MUTATION, () => ({ mutation, operation }))
            try {
                await Promise.all([...(callbacks ?? [])].map(async (mutationCallback) => {
                    try {
                        await mutationCallback(mutation)
                    } catch (error) {
                        this._reporter.reportError(store, 'store:onMutation', error, () => ({ operation }))
                    }
                }))
            } finally {
                this._operations.end(operation, store)
            }
        })

        this._registry.setMutationUnsubscribe(store, unsubscribe)
    }

    /**
     * Hooks the store `$onAction` once, when a callback, an event subscription or a deferred subscriber needs it.
     */
    executeStoreOnActionSubscription(store: Store, hasDeferredSubscribers = false): void {
        const { ACTION_BEFORE, ACTION_AFTER, ACTION_ERROR, ACTION_ON_ERROR } = STORE
        const storeHasEventSubscription = () => [ACTION_BEFORE, ACTION_AFTER, ACTION_ERROR, ACTION_ON_ERROR].some(
            eventName => this._events.hasEventSubscription(store, eventName)
        )
        if (
            this._registry.isOnActionHooked(store) || typeof store.$onAction !== 'function' || (
                !this._registry.getOnActionSubscriptions(store)?.size
                && !storeHasEventSubscription()
                && !hasDeferredSubscribers
            )) {
            return
        }

        this._registry.markOnActionHooked(store)
        store.$onAction(({ after, args, name, onError }) => {
            const invocationKey = storeHasEventSubscription() ? Symbol(getStoreInstanceScopedKey(name, store)) : undefined
            const callbacks = this._registry.getOnActionSubscriptions(store)
            if (!callbacks?.size && !invocationKey) {
                return
            }

            const storageKey = getStoreInstanceScopedKey(name, store)
            const callId = this._operations.nextSeq()
            const actionId = `${store.$id}#${callId}`
            const operation: Operation = { kind: 'store:action', action: name, sequence: callId }
            // The group must be closed exactly once, whichever way the action ends.
            let groupClosed = false
            const closeGroup = () => {
                if (callbacks?.size && !groupClosed) {
                    groupClosed = true
                    this._operations.end(operation, store)
                }
            }
            if (callbacks?.size) {
                this._operations.start(operation, store, () => ({ actionId, args }))
            }
            this._events.emit(store, STORE.ACTION_BEFORE, () => ({
                action: name, args, invocationKey, actionId, operation
            }))


            try {
                // Callbacks are invoked synchronously so that their after/onError collectors are filled before Pinia runs the action.
                const pending: Promise<void>[] = []
                callbacks?.forEach(callback => {
                    const result = this._operations.runSafely(
                        () => callback({
                            after: (afterCallback) => this._registry.addOnActionAfterCallback(name, store, afterCallback),
                            args,
                            name,
                            onError: (errorCallback) => this._registry.addOnActionOnErrorCallback(name, store, errorCallback)
                        }),
                        'store:onAction:callback:error',
                        store,
                        () => ({ actionId, operation })
                    )
                    if (result) {
                        pending.push(result)
                    }
                })

                this._operations.endAfter(pending, closeGroup)
                this.executeStoreOnActionAfterCallbacks(after, storageKey, store, name, actionId, callId, invocationKey)
                this.executeStoreOnActionOnErrorCallbacks(onError, storageKey, store, name, actionId, callId, invocationKey)
                this._registry.clearOnActionCallbacks(storageKey, store)
            } catch (error) {
                this._events.emit(store, STORE.ACTION_ERROR, () => ({
                    action: name, error, invocationKey, actionId, operation
                }))
                closeGroup()
                throw error
            }
        })
    }

    private executeStoreOnActionAfterCallbacks(
        after: (callback: (result: any) => void) => void,
        storageKey: string,
        store: Store,
        name: string,
        actionId: string,
        callId: number,
        invocationKey?: symbol
    ) {
        const afterCallbacks = this._registry.getOnActionAfterCallbacks(storageKey, store)
        const operation: Operation = { kind: 'store:action:after', action: name, sequence: callId }
        if (afterCallbacks?.length || invocationKey) {
            after((result) => {
                if (invocationKey && !this._registry.isDisposed(store)) {
                    this._events.emit(store, STORE.ACTION_AFTER, () => ({
                        action: name, result, invocationKey, actionId, operation
                    }))
                }
                if (!afterCallbacks?.length) {
                    return
                }
                this._operations.start(
                    operation,
                    store,
                    () => ({
                        actionId,
                        result
                    })
                )

                const pending = afterCallbacks.map(callback => this._operations.runSafely(
                    () => callback(result),
                    'storeOnActionAfterCallbacks',
                    store,
                    () => ({ actionId, 'action name': name, operation })
                ))

                this._operations.endAfter(pending, () => this._operations.end(operation, store))
            })
        }
    }

    private executeStoreOnActionOnErrorCallbacks(
        onError: (callback: (error: any) => void) => void,
        storageKey: string,
        store: Store,
        name: string,
        actionId: string,
        callId: number,
        invocationKey?: symbol
    ) {
        const onErrorCallbacks = this._registry.getOnActionOnErrorCallbacks(storageKey, store)
        const operation: Operation = { kind: 'store:action:onError', action: name, sequence: callId }

        if (onErrorCallbacks?.length || invocationKey) {
            onError((error) => {
                if (invocationKey && !this._registry.isDisposed(store)) {
                    this._events.emit(store, STORE.ACTION_ON_ERROR, () => ({
                        action: name, error, invocationKey, actionId, operation
                    }))
                }
                if (!onErrorCallbacks?.length) {
                    return
                }
                this._operations.start(operation, store, () => ({
                    actionId,
                    'action name': name,
                    error
                }))

                const pending = onErrorCallbacks.map(callback => this._operations.runSafely(
                    () => callback(error),
                    'store:onAction:onError:error',
                    store,
                    () => ({ actionId, operation })
                ))

                this._operations.endAfter(pending, () => this._operations.end(operation, store))
            })
        }
    }
}
