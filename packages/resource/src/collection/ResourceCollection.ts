import type { StateTree, StoreGeneric } from 'pinia'
import { toRaw, toRef, watch } from 'vue'
import type { ResourceCollectionOptions, ResourceConcurrency, ResourceMapping } from '../types'
import { assertResourceKey } from '../validation'

function isCollectionOptions(value: unknown): value is ResourceCollectionOptions {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export class ResourceCollection {
  private readonly addedState: string[] = []
  private readonly addedMembers: string[] = []

  private constructor(
    private readonly options: ResourceCollectionOptions,
    private readonly store: StoreGeneric,
    private readonly state: StateTree,
    private readonly defaultConcurrency?: ResourceConcurrency,
  ) {}

  static create(
    options: unknown,
    store: StoreGeneric,
    state: StateTree,
    defaultConcurrency?: ResourceConcurrency,
  ): ResourceCollection | undefined {
    if (options === undefined || options === false) return
    if (!isCollectionOptions(options)) {
      throw new TypeError('Collection options must be an object or false')
    }
    return new ResourceCollection(options, store, state, defaultConcurrency)
  }

  createMapping(): ResourceMapping {
    return {
      trigger: {
        type: 'watch',
        select: store => [store.filters, store.sort, store.page, store.itemsPerPage],
        deep: true,
        immediate: this.options.immediate,
      },
      method: 'findAll',
      args: ({ store, signal }) => [{
        filters: store.filters,
        sort: store.sort,
        page: store.page,
        itemsPerPage: store.itemsPerPage,
      }, { signal }],
      apply: (result, { store }) => { store.$state[this.target] = result },
      concurrency: this.defaultConcurrency ?? 'latest',
    }
  }

  initialize(): void {
    this.validateOptions()
    this.installState(this.createInitialState())
  }

  registerTriggers(): void {
    if (this.options.resetPageOnFilterChange === false) return
    watch(() => this.state.filters, () => {
      if (this.state.page !== 1) this.state.page = 1
    }, { deep: true, flush: 'sync' })
  }

  rollback(): void {
    for (const key of this.addedMembers) Reflect.deleteProperty(this.store, key)
    for (const key of this.addedState) Reflect.deleteProperty(this.state, key)
  }

  private get target(): string {
    return this.options.target ?? 'items'
  }

  private validateOptions(): void {
    if (this.options.initial !== undefined
      && (!this.options.initial || typeof this.options.initial !== 'object' || Array.isArray(this.options.initial))) {
      throw new TypeError('Collection initial values must be an object')
    }
    const initial = this.options.initial ?? {}
    assertResourceKey(this.target)
    if (initial.filters !== undefined && (!initial.filters || typeof initial.filters !== 'object' || Array.isArray(initial.filters))) {
      throw new TypeError('Collection filters must be an object')
    }
    if (['filters', 'sort', 'page', 'itemsPerPage'].includes(this.target)) {
      throw new TypeError(`Collection target '${this.target}' conflicts with collection parameters`)
    }
    const page = initial.page ?? 1
    const itemsPerPage = initial.itemsPerPage ?? 10
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(itemsPerPage) || itemsPerPage < 1) {
      throw new TypeError('page and itemsPerPage must be positive integers')
    }
  }

  private createInitialState(): Record<string, unknown> {
    const initial = this.options.initial ?? {}
    return {
      filters: structuredClone(toRaw(initial.filters ?? {})),
      sort: structuredClone(toRaw(initial.sort ?? null)),
      page: initial.page ?? 1,
      itemsPerPage: initial.itemsPerPage ?? 10,
      [this.target]: [],
    }
  }

  private installState(values: Record<string, unknown>): void {
    for (const key of Object.keys(values)) {
      if (key in this.store && !Object.prototype.hasOwnProperty.call(this.store.$state, key)) {
        throw new TypeError(`Resource property '${key}' conflicts with a store member`)
      }
    }
    for (const [key, value] of Object.entries(values)) {
      if (!Object.prototype.hasOwnProperty.call(this.store.$state, key)) {
        this.state[key] = value
        this.addedState.push(key)
      }
      if (!(key in this.store)) {
        Reflect.set(this.store, key, toRef(this.state, key))
        this.addedMembers.push(key)
      }
    }
  }
}
