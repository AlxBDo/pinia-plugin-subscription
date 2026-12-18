import { defineStore } from "pinia"
import type {
    DefineSetupStoreOptions,
    SetupStoreDefinition,
    _ExtractActionsFromSetupStore,
    _ExtractGettersFromSetupStore,
    _ExtractStateFromSetupStore,
    _GettersTree
} from "pinia"
import type { AnyObject } from "../types"
import type {
    DefineAStoreSetup,
    DefineAStoreSetupContext
} from "../types/store"
import type { PluginStoreOptions } from "../types/enhanced-store"

/**
 * Options parameter of pinia's `defineStore()` for setup stores, derived from
 * the setup function return type.
 */
type DefineAStoreSetupOptions<Id extends string, SS> = DefineSetupStoreOptions<
    Id,
    _ExtractStateFromSetupStore<SS>,
    _ExtractGettersFromSetupStore<SS>,
    _ExtractActionsFromSetupStore<SS>
>

const defineAStoreSetupContexts = new WeakMap<object, DefineAStoreSetupContext<AnyObject>>()

const defineAStoreSetupContextsById = new Map<string, DefineAStoreSetupContext<AnyObject>>()
const setupContextDisposeWrappedStores = new WeakSet<object>()


export function defineAStoreSetup<Id extends string, SS>(
    id: Id,
    storeDefinition: DefineAStoreSetup<SS>,
    options: PluginStoreOptions
): SetupStoreDefinition<Id, SS> {
    let setupContext: DefineAStoreSetupContext<SS> | undefined
    const shouldStoreSetupContext = options?.storeOptions?.enhancedStore === true

    // `storeOptions` augments pinia's DefineStoreOptionsBase (see createPlugin.ts);
    // the assertion stays valid in compilation units where the augmentation is not loaded.
    const useStore = defineStore(
        id,
        () => {
            setupContext = {
                id,
                extensions: {}
            }

            if (shouldStoreSetupContext) {
                defineAStoreSetupContextsById.set(id, setupContext as DefineAStoreSetupContext<AnyObject>)
            }

            return storeDefinition(setupContext)
        },
        options as unknown as DefineAStoreSetupOptions<Id, SS>
    )

    return Object.assign(((...args: Parameters<typeof useStore>) => {
        const store = useStore(...args)

        if (shouldStoreSetupContext && setupContext) {
            defineAStoreSetupContexts.set(store, setupContext as DefineAStoreSetupContext<AnyObject>)
            defineAStoreSetupContextsById.delete(id)
            registerSetupContextCleanupOnDispose(store as AnyObject, id)
        }

        return store
    }) as typeof useStore, useStore)
}

/**
 * Get the setup context associated with a store instance (or pending store id).
 * @param store The store instance, or an object exposing the store `$id`.
 * @returns The setup context when the store was defined with `enhancedStore` enabled, undefined otherwise.
 */
export function getDefineAStoreSetupContext(store: object): DefineAStoreSetupContext<AnyObject> | undefined {
    const storeRecord = store as AnyObject

    return defineAStoreSetupContexts.get(store)
        ?? (typeof storeRecord?.$id === 'string'
            ? defineAStoreSetupContextsById.get(storeRecord.$id)
            : undefined)
}

/**
 * Get the enhanced store from the context.
 * @template TEnhancedStore The type of the enhanced store.
 * @param ctx The context containing the extensions.
 * @returns The enhanced store casted to the specified types.
 */
export function getEnhancedStore<TEnhancedStore>(
    ctx: DefineAStoreSetupContext<TEnhancedStore>
): TEnhancedStore
export function getEnhancedStore<TEnhancedStore>(
    ctx: DefineAStoreSetupContext<unknown>
): TEnhancedStore
export function getEnhancedStore<TEnhancedStore>(
    ctx: DefineAStoreSetupContext<unknown>
): TEnhancedStore {
    const enhancedStore = ctx.extensions.enhancedStore

    if (!enhancedStore) {
        throw new Error(`${ctx.id}Store - getEnhancedStore - Error: enhanced store is required`)
    }

    return enhancedStore as TEnhancedStore
}

function registerSetupContextCleanupOnDispose(
    store: AnyObject,
    id: string
): void {
    if (setupContextDisposeWrappedStores.has(store) || typeof store.$dispose !== 'function') {
        return
    }

    const originalDispose = store.$dispose as (...args: unknown[]) => unknown
    store.$dispose = (...args: unknown[]) => {
        defineAStoreSetupContexts.delete(store)
        defineAStoreSetupContextsById.delete(id)
        return originalDispose.apply(store, args)
    }
    setupContextDisposeWrappedStores.add(store)
}

/**
 * Set the enhanced store in context with deprecated alias support.
 * @template TEnhancedStore The type of the enhanced store.
 * @param ctx The context containing the extensions.
 * @param store The store to expose as enhancement.
 */
export function setEnhancedStore<TEnhancedStore>(
    ctx: DefineAStoreSetupContext<TEnhancedStore>,
    store: TEnhancedStore
): void
export function setEnhancedStore<TEnhancedStore>(
    ctx: DefineAStoreSetupContext<unknown>,
    store: TEnhancedStore
): void
export function setEnhancedStore(
    ctx: DefineAStoreSetupContext<unknown>,
    store: unknown
): void {
    ctx.extensions.enhancedStore = store
}