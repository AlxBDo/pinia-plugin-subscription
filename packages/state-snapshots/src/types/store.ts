import type { Store } from "pinia"
import type { CreateStateSnapshotKeys } from "./plugin";


export interface RollbackActionParams {
    action: string
    stateKeys?: CreateStateSnapshotKeys
}

export interface ActionEventPayload extends Record<string, unknown> {
    action: string
    invocationKey: symbol
}

export type RollbackAfterFailureParams = { [key: string]: CreateStateSnapshotKeys }

export type ResetStoreCallback = (store?: Store) => void

export interface StateRestoredStoreOptions {
    /**
     * Callback invoked when the store is reset.
     */
    onReset?: ResetStoreCallback
    /**
     * Whether to override the default reset behavior for the store.
     */
    overrideReset?: boolean
    /**
     * Parameters for rolling back the store after a failure.
     */
    rollbackAfterFailure?: RollbackAfterFailureParams | true
}