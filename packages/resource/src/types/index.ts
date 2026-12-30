import type { PiniaPluginContext, StoreGeneric } from 'pinia'
import type { PluginExecutionOptions, PluginHydrationScheduler, StoreEvent } from 'pinia-plugin-subscription/types'
import type { RESOURCE_EVENTS } from '../events'

export type ResourceConcurrency = 'latest' | 'parallel' | 'skip-while-running'

export interface ResourceAction {
  name: string
  args: unknown[]
  result?: unknown
}

export interface ResourceContext<Store = StoreGeneric> {
  store: Store
  signal: AbortSignal
  action?: ResourceAction
}

type ResourceCallback<Args extends unknown[], Result> = {
  call(...args: Args): Result
}['call']

export type ResourceTrigger<Store = StoreGeneric> =
  | { type: 'watch'; select: ResourceCallback<[store: Store], unknown>; deep?: boolean; immediate?: boolean }
  | { type: 'action'; name: string; phase?: 'before' | 'after' }
  | { type: 'manual' }

export interface ResourceRefresh {
  intervalMs: number
  mapping?: string
}

export interface ResourceMapping<Store = StoreGeneric> {
  trigger: ResourceTrigger<Store>
  method: string
  args?: ResourceCallback<[context: ResourceContext<Store>], unknown[]>
  apply?: ResourceCallback<[result: unknown, context: ResourceContext<Store>], void>
  debounceMs?: number
  concurrency?: ResourceConcurrency
  refresh?: ResourceRefresh
}

export interface ResourceMappingDefaults {
  debounceMs?: number
  concurrency?: ResourceConcurrency
}

export interface ResourceCollectionState<Filters = Record<string, unknown>, Sort = unknown> {
  filters: Filters
  sort: Sort
  page: number
  itemsPerPage: number
}

export interface ResourceCollectionInitial {
  filters?: Record<string, unknown>
  sort?: unknown
  page?: number
  itemsPerPage?: number
}

export interface ResourceCollectionOptions {
  initial?: ResourceCollectionInitial
  target?: string
  immediate?: boolean
  resetPageOnFilterChange?: boolean
}

export interface ResourceStoreOptions {
  repository: object | ((store: StoreGeneric) => object)
  collection?: false | ResourceCollectionOptions
  defaults?: ResourceMappingDefaults
  mappings?: Record<string, ResourceMapping | false>
}

export interface ResourceSubscriberOptions {
  defaults?: ResourceMappingDefaults
  mappings?: Record<string, ResourceMapping | false>
  execution?: PluginExecutionOptions
  hydrationScheduler?: PluginHydrationScheduler
  environment?: 'client' | 'server'
  onError?: (error: unknown, details: { store: StoreGeneric; mapping: string }) => void
}

/** Payload of the `resource:*` events. Arguments and results are deliberately left out. */
export interface ResourceEventPayload {
  mapping: string
  /** Unique among the requests of one store instance. */
  operationId: number
  /** Name of the store action which triggered the request. */
  action?: string
}

export interface ResourceEvent extends Omit<StoreEvent, 'name' | 'payload'> {
  name: typeof RESOURCE_EVENTS[keyof typeof RESOURCE_EVENTS]
  payload: ResourceEventPayload
}

export type ResourceEventCallback = (event: ResourceEvent) => void | Promise<void>

export interface ResourceStatus {
  pending: number
  error: unknown
}

export interface ResourceController {
  status: Record<string, ResourceStatus>
  refresh(mapping?: string): Promise<unknown>
  onEvent(callback: ResourceEventCallback): () => void
}

export type ResourceRepositoryFactory = (store: PiniaPluginContext['store']) => object

type MethodKeys<Repository> = {
  [Key in keyof Repository]-?: Repository[Key] extends (...args: never[]) => unknown ? Key : never
}[keyof Repository] & string

export type TypedResourceMapping<Store, Repository, Key extends MethodKeys<Repository>> =
  Omit<ResourceMapping<Store>, 'method' | 'args' | 'apply'> & {
    method: Key
    args: (context: ResourceContext<Store>) =>
      Parameters<Extract<Repository[Key], (...args: never[]) => unknown>>
    apply?: (
      result: Repository[Key] extends (...args: never[]) => infer Result ? Awaited<Result> : never,
      context: ResourceContext<Store>,
    ) => void
  }

export type { MethodKeys }
