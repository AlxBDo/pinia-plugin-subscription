import type { StateTree, Store } from "pinia"
import type { DeepReadonly } from "vue"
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

export type ResetStoreCallback<State extends StateTree = StateTree> =
    (store: Store, initialState: DeepReadonly<State>) => void | Promise<void>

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