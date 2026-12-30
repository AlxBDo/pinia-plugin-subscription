import {
    getActionStoreKey,
    hasDeniedFirstChar,
    EnhancedStore,
    PLUGIN_EVENTS,
    STORE_EVENTS
} from 'pinia-plugin-subscription/helpers'
import { createStateSnapshot, restoreStateSnapshot } from "../factories/state-snapshot"
import { deepClone } from '../utils/deep-clone'

import type { StateTree, Store as PiniaStore, PiniaPluginContext } from 'pinia'
import type { } from 'pinia-plugin-subscription'
import type { AnyObject, StoreEvent } from 'pinia-plugin-subscription/types'
import type { CreateStateSnapshotKeys, StateSnapshot } from '../types/plugin'
import type { ActionEventPayload, ResetStoreCallback, RollbackActionParams } from '../types/store'

function isActionEventPayload(payload: unknown): payload is ActionEventPayload {
    return !!payload && typeof payload === 'object' && !Array.isArray(payload)
        && 'action' in payload && typeof payload.action === 'string'
        && 'invocationKey' in payload && typeof payload.invocationKey === 'symbol'
}

function getActionEventPayload(event: StoreEvent): ActionEventPayload {
    const payload = typeof event.payload === 'function' ? event.payload() : event.payload
    if (!isActionEventPayload(payload)) {
        throw new TypeError(`Invalid payload for event '${event.name}'`)
    }
    return payload
}


/**
 * Handles rollback state snapshots for Pinia stores.
 * This class provides methods to add rollback actions to stores,
 * create rollback snapshots, and manage the state snapshots internally.
 */
export default class StateSnapshots extends EnhancedStore {
    private _isInitialized: boolean = false
    protected override _name = 'StateSnapshots'
    protected static _requiredKeys: string[] = ['overrideReset', 'rollbackAfterFailure']
    protected static _requiredKeysValidation: 'some' = 'some'
    private _rollbackSnapshotsParams: Map<string, unknown> = new Map()
    private _stateSnapshots: Map<symbol, { store: PiniaStore, snapshot: StateSnapshot }> = new Map()
    private readonly resetCallbacks = new Set<{ callback: ResetStoreCallback }>()


    private addOnResetStoreSubscriptionCollector(store: PiniaPluginContext['store']) {
        store.$onResetStore = (callback: ResetStoreCallback) => {
            const subscription = { callback }
            this.resetCallbacks.add(subscription)
            return () => { this.resetCallbacks.delete(subscription) }
        }
    }


    /**
     * Adds a rollback action to the given store.
     * This method extends the store with a $rollbackAfterFailure function that handles rollback logic for actions.
     * The action arguments are forwarded through apply(), so they must be provided as a single array.
     * @param store The store to which the rollback action will be added.
     * @returns void
     */
    addRollbackAction(store: PiniaStore): void {
        if (typeof store?.$rollbackAfterFailure === 'function') {
            return
        }

        store.$rollbackAfterFailure = async ({ action, stateKeys }: RollbackActionParams, args: any[] = []) => {
            const actionFn = (store as AnyObject)[action]
            if (typeof actionFn !== 'function' || hasDeniedFirstChar(action)) {
                throw new TypeError(`Invalid rollback action: ${action}`)
            }

            const keys: CreateStateSnapshotKeys = stateKeys === undefined || (Array.isArray(stateKeys) && stateKeys.length === 0)
                ? 'all'
                : stateKeys

            const snapshotKey = this.tryCreateStateSnapshot(store, action, () => this.saveStateSnapshot(store, action, keys))
            try {
                await actionFn.apply(store, args)
            } catch (error) {
                if (snapshotKey) {
                    try {
                        this.patchStore(snapshotKey, store)
                    } catch (restoreError) {
                        throw new AggregateError([error, restoreError], `Failed to restore snapshot for action '${action}'`)
                    }
                }
                throw error
            } finally {
                this.removeStateSnapshot(snapshotKey)
            }
        }
    }

    private createStateSnapshot(store: PiniaStore, actionName: string, snapshotKey: symbol) {
        if (!this._rollbackSnapshotsParams.has(actionName)) {
            return
        }
        const stateKeys = this._rollbackSnapshotsParams.get(actionName)
        if (stateKeys !== 'all' && !Array.isArray(stateKeys)) {
            throw new TypeError(`Invalid snapshot keys for action '${actionName}'`)
        }

        const keys: CreateStateSnapshotKeys = (stateKeys.length === 0 || stateKeys[0] === 'all') ? 'all' : stateKeys
        return this.saveStateSnapshot(store, actionName, keys, snapshotKey)
    }

    private addRollbackStoreEventsSubscriber(store: PiniaStore) {
        const patchStoreAndRemoveSnapshot = (actionName: string, error: unknown, snapshotKey: symbol, operation: unknown, actionId: unknown) => {
            try {
                this.patchStore(snapshotKey, store)
                this.emit(store, `debug:statesnapshots:${actionName.toLowerCase()}:store:patched`, () => ({
                    operation, actionId
                }))
            } catch (restoreError) {
                throw new AggregateError([error, restoreError], `Failed to restore snapshot for action '${actionName}'`)
            } finally {
                this.removeStateSnapshot(snapshotKey)
            }
        }

        this.addEventSubscription(STORE_EVENTS.ACTION_BEFORE, event => {
            const { action, invocationKey } = getActionEventPayload(event)
            this.tryCreateStateSnapshot(store, action, () => this.createStateSnapshot(store, action, invocationKey))
        })
        this.addEventSubscription(STORE_EVENTS.ACTION_AFTER, event => {
            const { invocationKey } = getActionEventPayload(event)
            this.removeStateSnapshot(invocationKey)
        })
        this.addEventSubscription(STORE_EVENTS.ACTION_ERROR, event => {
            const { invocationKey } = getActionEventPayload(event)
            this.removeStateSnapshot(invocationKey)
        })
        this.addEventSubscription(STORE_EVENTS.ACTION_ON_ERROR, event => {
            const { action, error, invocationKey, operation, actionId } = getActionEventPayload(event)
            patchStoreAndRemoveSnapshot(action, error, invocationKey, operation, actionId)
        })
    }

    protected override init() {
        if (this._isInitialized) return
        super.init()

        const store = this.store as PiniaPluginContext['store']
        this.initializeRollback(store)
        this.initializeReset(store)
        this.onDispose(() => this.cleanup())
        this._isInitialized = true
    }

    private initializeRollback(store: PiniaPluginContext['store']): void {
        const rollbackAfterFailure = this.options?.rollbackAfterFailure
        if (rollbackAfterFailure) {
            if (typeof rollbackAfterFailure === 'object') {
                Object.keys(rollbackAfterFailure).forEach(key => {
                    this._rollbackSnapshotsParams.set(key, rollbackAfterFailure[key])
                })
            }
            this.addRollbackStoreEventsSubscriber(store)
        }
        this.addRollbackAction(store)
    }

    private initializeReset(store: PiniaPluginContext['store']): void {
        const onReset = this.options.onReset
        if (!this.options.overrideReset && typeof onReset !== 'function') return

        const previousOnResetStore = store.$onResetStore
        this.addOnResetStoreSubscriptionCollector(store)
        const installedOnResetStore = store.$onResetStore
        if (typeof onReset === 'function') {
            this.resetCallbacks.add({ callback: onReset })
        }
        this.registerResetFinalization(store, previousOnResetStore, installedOnResetStore)
    }

    private registerResetFinalization(
        store: PiniaPluginContext['store'],
        previousOnResetStore: PiniaPluginContext['store']['$onResetStore'],
        installedOnResetStore: PiniaPluginContext['store']['$onResetStore']
    ): void {
        let finalized = false
        this.addEventSubscription(PLUGIN_EVENTS.EXECUTION.END, () => {
            if (finalized) return
            finalized = true
            if (!this.rewriteResetStore(store, store.$state)) {
                this.handleResetCaptureFailure(store, previousOnResetStore, installedOnResetStore)
            }
        })
    }

    private handleResetCaptureFailure(
        store: PiniaPluginContext['store'],
        previousOnResetStore: PiniaPluginContext['store']['$onResetStore'],
        installedOnResetStore: PiniaPluginContext['store']['$onResetStore']
    ): void {
        this.resetCallbacks.clear()
        if (store.$onResetStore !== installedOnResetStore) return
        if (previousOnResetStore) {
            store.$onResetStore = previousOnResetStore
        } else {
            delete store.$onResetStore
        }
    }

    private cleanup(): void {
        this._isInitialized = false
        this._rollbackSnapshotsParams.clear()
        this._stateSnapshots.clear()
        this.resetCallbacks.clear()
    }

    private patchStore(snapshotKey: symbol, store: PiniaStore): void {
        const entry = this._stateSnapshots.get(snapshotKey)
        if (!entry || entry.store !== store) {
            return
        }

        store.$patch((state: StateTree) => restoreStateSnapshot(state, entry.snapshot))
    }

    /**
     * Removes a state snapshot identified by the given snapshot key from the internal state snapshot tracking.
     * @param snapshotKey The key of the state snapshot to be removed.
     * @returns void
     */
    private removeStateSnapshot(snapshotKey?: symbol): void {
        if (!snapshotKey) {
            return
        }

        this._stateSnapshots.delete(snapshotKey)
    }

    private rewriteResetStore(
        store: PiniaPluginContext['store'],
        initState: StateTree
    ): boolean {
        let callId = 0
        let callErrorId = 1000
        let safeState: StateTree
        try {
            safeState = deepClone(initState)
        } catch (error) {
            this.reportError(store, 'debug:statesnapshots:store:reset:rewrite:error', error)
            console.error(
                `Failed to capture initial reset state for store '${store.$id}'; the store's existing reset method was preserved.`,
                error
            )
            return false
        }

        store.$reset = () => {
            const state = deepClone(safeState)
            if (this.resetCallbacks.size > 0) {
                this.emit(store, 'debug:statesnapshots:store:$reset:execute:callbacks', () => ({
                    callbacks: this.resetCallbacks.size,
                    operation: { kind: 'store:reset', sequence: ++callId }
                }))
                const reportCallbackError = (error: unknown) => {
                    this.reportError(store, 'debug:statesnapshots:store:reset:rewrite:callback:error', error, () => ({
                        operation: { kind: 'store:reset', sequence: ++callErrorId }
                    }))
                    console.error(`Error occurred while executing reset callbacks for store '${store.$id}':`, error)
                }
                for (const { callback } of [...this.resetCallbacks]) {
                    try {
                        const result = callback(store, deepClone(safeState))
                        if (result) void result.catch(reportCallbackError)
                    } catch (error) {
                        reportCallbackError(error)
                    }
                }
            }
            store.$patch(state)
            this.emit(store, 'debug:statesnapshots:store:$reset:store:patched', () => ({
                state,
                operation: { kind: 'store:reset', sequence: ++callId }
            }))
        }
        return true
    }

    /**
     * Saves the current state snapshot for a given store and action.
     * @param store The Pinia store instance.
     * @param actionName The name of the action being executed.
     * @param stateKeys The state keys to include in the snapshot, or 'all' for the full state.
     * @param snapshotKey Optional invocation key for correlating action lifecycle events.
     * @returns A unique symbol key representing the saved snapshot.
     */
    private saveStateSnapshot(
        store: PiniaStore,
        actionName: string,
        stateKeys: CreateStateSnapshotKeys,
        snapshotKey = Symbol(getActionStoreKey(actionName, store))
    ): symbol {
        this._stateSnapshots.set(snapshotKey, {
            store,
            snapshot: createStateSnapshot(
                store.$state,
                stateKeys
            )
        })
        return snapshotKey
    }

    private tryCreateStateSnapshot(
        store: PiniaStore, actionName: string, capture: () => symbol | undefined
    ): symbol | undefined {
        try {
            return capture()
        } catch (error) {
            console.error(
                `Failed to create rollback snapshot for action '${actionName}' in store '${store.$id}'; the action will run without this rollback snapshot.`,
                error
            )
        }
    }
}