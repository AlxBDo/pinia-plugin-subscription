import { defineStore } from "pinia"
import { defineAStoreSetup } from "./setup-context"
import type {
    DefineStoreOptions,
    SetupStoreDefinition,
    StateTree,
    StoreDefinition,
    _ExtractActionsFromSetupStore,
    _ExtractGettersFromSetupStore,
    _ExtractStateFromSetupStore,
    _GettersTree
} from "pinia"
import type { AnyObject } from "../types"
import type {
    DefineAStoreDefinition,
    DefineAStoreSetupContext,
    DefineAStoreSetup,
    EmptyExtensions,
    StoreOptions
} from "../types/store"
import type { PluginStoreOptions } from "../types/enhanced-store"



/**
 * Define a store with the setup API. State, getters and actions are inferred
 * from the setup function return, exactly like pinia's `defineStore`, so
 * store members are listed by IDEs and action prototypes are preserved.
 * @template Id The type of the store identifier.
 * @template SS The type of the setup function return.
 * @param id The unique identifier for the store.
 * @param storeDefinition The setup function defining the store.
 * @param options Optional store options.
 * @returns The defined store.
 */
export function defineAStore<Id extends string, SS>(
    id: Id,
    storeDefinition: (ctx?: DefineAStoreSetupContext<AnyObject>) => SS,
    options?: StoreOptions
): SetupStoreDefinition<Id, SS>
/**
 * Define a store with the options API, mirroring pinia's `defineStore` inference.
 * @template Id The type of the store identifier.
 * @template S The type of the store's state.
 * @template G The type of the store's getters.
 * @template A The type of the store's actions.
 * @param id The unique identifier for the store.
 * @param storeDefinition The store options definition.
 * @param options Optional store options.
 * @returns The defined store.
 */
export function defineAStore<Id extends string, S extends StateTree = {}, G extends _GettersTree<S> = {}, A = {}>(
    id: Id,
    storeDefinition: Omit<DefineStoreOptions<Id, S, G, A>, 'id'>,
    options?: StoreOptions
): StoreDefinition<Id, S, G, A>
/**
 * Define a store with explicit store/state types, e.g. when plugins augment
 * the store with members not returned by the setup function.
 * @template Sto The type of the store.
 * @template Sta The type of the store's state.
 * @param id The unique identifier for the store.
 * @param storeDefinition The store definition, either as an options object or a setup function.
 * @param options Optional store options.
 * @returns The defined store.
 */
export function defineAStore<Sto, Sta>(
    id: string,
    storeDefinition:
        | Omit<DefineStoreOptions<string, StateTree & Sta, AnyObject, Partial<Sto>>, 'id'>
        | ((ctx?: DefineAStoreSetupContext<Sto & Sta>) => AnyObject),
    options?: StoreOptions
): DefineAStoreDefinition<Sto, Sta>
export function defineAStore(
    id: string,
    storeDefinition:
        | Omit<DefineStoreOptions<string, StateTree, AnyObject, AnyObject>, 'id'>
        | DefineAStoreSetup<AnyObject>,
    options?: StoreOptions
): StoreDefinition {
    const storeOptions: PluginStoreOptions = options ? { storeOptions: options } : {} as PluginStoreOptions

    return (typeof storeDefinition === 'function'
        ? defineAStoreSetup(
            id,
            storeDefinition as DefineAStoreSetup<AnyObject>,
            storeOptions
        )
        : defineAStoreOptionApi(
            id,
            storeDefinition,
            storeOptions
        )) as StoreDefinition
}

/**
 * Define a store with a required, fully typed setup context. State, getters
 * and actions are inferred from the setup function return.
 * @template Id The type of the store identifier.
 * @template SS The type of the setup function return.
 * @template TExtraExtensions The type of the store's extra extensions.
 * @param id The unique identifier for the store.
 * @param storeDefinition The setup function defining the store.
 * @param options Optional store options.
 * @returns The defined store with setup context.
 */
export function defineAStoreCtx<Id extends string, SS, TExtraExtensions extends Record<string, unknown> = EmptyExtensions>(
    id: Id,
    storeDefinition: (ctx: DefineAStoreSetupContext<unknown, TExtraExtensions>) => SS,
    options?: StoreOptions
): SetupStoreDefinition<Id, SS>
/**
 * Define a store with a setup context and explicit store/state types, e.g.
 * when plugins augment the store with members not returned by the setup function.
 * @template Sto The type of the store.
 * @template Sta The type of the store's state.
 * @template TExtraExtensions The type of the store's extra extensions.
 * @param id The unique identifier for the store.
 * @param storeDefinition The setup function defining the store.
 * @param options Optional store options.
 * @returns The defined store with setup context.
 */
export function defineAStoreCtx<Sto, Sta, TExtraExtensions extends Record<string, unknown> = EmptyExtensions>(
    id: string,
    storeDefinition: (ctx: DefineAStoreSetupContext<Sto & Sta, TExtraExtensions>) => AnyObject,
    options?: StoreOptions
): DefineAStoreDefinition<Sto, Sta>
export function defineAStoreCtx(
    id: string,
    storeDefinition: DefineAStoreSetup<AnyObject, any>,
    options?: StoreOptions
): StoreDefinition {
    const storeOptions: PluginStoreOptions = options
        ? { storeOptions: { ...options, enhancedStore: true } }
        : { storeOptions: { enhancedStore: true } } as PluginStoreOptions

    return defineAStoreSetup(
        id,
        storeDefinition,
        storeOptions
    ) as StoreDefinition
}

export function defineAStoreOptionApi<Id extends string, S extends StateTree = {}, G extends _GettersTree<S> = {}, A = {}>(
    id: Id,
    storeDefinition: Omit<DefineStoreOptions<Id, S, G, A>, 'id'>,
    options?: PluginStoreOptions
): StoreDefinition<Id, S, G, A> {
    if (options) {
        storeDefinition = { ...storeDefinition, ...(options ?? {}) }
    }

    return defineStore(id, storeDefinition)
}