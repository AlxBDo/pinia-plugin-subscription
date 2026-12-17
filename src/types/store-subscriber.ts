import type { PiniaPluginContext } from "pinia";
import type EnhancedStore from "../enhanced-store/EnhancedStore";
import type { EnhancedStoreOptions } from "../types/plugin";


type StoreConstructor<Instance extends EnhancedStore> = typeof EnhancedStore & {
    prototype: Instance
}

export type CreateInstance<Instance extends EnhancedStore> =
    | StoreConstructor<Instance>
    | ((store: PiniaPluginContext['store'], options: EnhancedStoreOptions) => Instance | undefined)