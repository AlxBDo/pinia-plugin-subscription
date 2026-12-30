import { describe, expectTypeOf, it } from 'vitest'
import { defineAStore } from 'pinia-plugin-subscription'
import { defineResourceMapping } from '../mapping'
import { RESOURCE_EVENTS } from '../events'
import type { ResourceCollectionState, ResourceController, ResourceEventPayload, ResourceStoreOptions } from '../types'
import type {} from '../index'
import type { StoreGeneric } from 'pinia'

type ExampleStore = StoreGeneric & {
  query: string
  items: string[]
}

interface Repository {
  findAll(query: string, limit: number): Promise<string[]>
}

interface Property {
  id: number
  name: string
}

interface PropertyFilters {
  insured: boolean
}

interface PropertySort {
  field: string
  direction: 'asc' | 'desc'
}

interface PropertiesState extends ResourceCollectionState<PropertyFilters, PropertySort> {
  items: Property[]
}

type PropertiesStore = Record<never, never>

describe('resource mapping types', () => {
  it('types resource event callbacks and their unsubscribe function', () => {
    type Event = Parameters<Parameters<ResourceController['onEvent']>[0]>[0]
    expectTypeOf<Event['name']>().toEqualTypeOf<typeof RESOURCE_EVENTS[keyof typeof RESOURCE_EVENTS]>()
    expectTypeOf<Event['payload']>().toEqualTypeOf<ResourceEventPayload>()
    expectTypeOf<ReturnType<ResourceController['onEvent']>>().toEqualTypeOf<() => void>()
  })

  it('exposes collection state from the store definition without consumer casts', () => {
    const repository = {
      async findAll(
        _query: ResourceCollectionState<PropertyFilters, PropertySort>,
        _options: { signal: AbortSignal },
      ): Promise<Property[]> {
        return []
      },
    }
    const useProperties = defineAStore<PropertiesStore, PropertiesState>('properties', () => ({}), {
      resource: {
        repository,
        collection: {
          initial: {
            filters: { insured: false },
            sort: { field: 'name', direction: 'asc' },
          },
        },
      },
    })
    const store = useProperties()
    expectTypeOf(store.filters.insured).toEqualTypeOf<boolean>()
    expectTypeOf(store.sort.field).toEqualTypeOf<string>()
    expectTypeOf(store.items).toEqualTypeOf<Property[]>()
    expectTypeOf(store.$state.filters).toEqualTypeOf<PropertyFilters>()
    expectTypeOf(store.$state.page).toEqualTypeOf<number>()
    expectTypeOf(store.$state.itemsPerPage).toEqualTypeOf<number>()
    // @ts-expect-error unknown filters must not be accepted
    store.filters.unknown = true
  })

  it('checks repository arguments and result', () => {
    const define = defineResourceMapping<ExampleStore, Repository>()
    const mapping = define({
      trigger: { type: 'manual' },
      method: 'findAll',
      args: ({ store }) => [store.query, 10],
      apply: (result, { store }) => { store.items = result },
    })
    expectTypeOf(mapping.method).toEqualTypeOf<'findAll'>()
    const options: ResourceStoreOptions = {
      repository: { findAll: async () => ['item'] },
      mappings: { load: mapping },
    }
    expectTypeOf(options).toEqualTypeOf<ResourceStoreOptions>()
    define({
      trigger: { type: 'manual' },
      method: 'findAll',
      // @ts-expect-error the first argument must be a string
      args: () => [1, 10],
    })
    define({
      trigger: { type: 'manual' },
      // @ts-expect-error unknown repository method
      method: 'missing',
      args: () => ['query', 10],
    })
  })
})
