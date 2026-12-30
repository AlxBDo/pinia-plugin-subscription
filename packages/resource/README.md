# pinia-plugin-repository-store

`pinia-plugin-repository-store` connects Pinia stores to application-supplied repositories.
It is a subscriber for `pinia-plugin-subscription`; repositories are ordinary
objects and need not depend on Pinia or HTTP.

## Installation

```bash
npm install pinia vue pinia-plugin-subscription pinia-plugin-repository-store
```

```ts
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { createResourceSubscriber } from 'pinia-plugin-repository-store'
import App from './App.vue'

const pinia = createPinia()
pinia.use(createPlugin([createResourceSubscriber()]))
createApp(App).use(pinia).mount('#app')
```

Create a separate subscriber and Pinia instance for each application or SSR
request. Do not share request-specific repositories between users.

## Collections

```ts
import { defineAStore } from 'pinia-plugin-subscription'
import type { ResourceCollectionState } from 'pinia-plugin-repository-store'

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

const propertyRepository = {
  async findAll(
    query: ResourceCollectionState<PropertyFilters, PropertySort>,
    { signal }: { signal: AbortSignal },
  ): Promise<Property[]> {
    const response = await fetch('/api/properties', { signal })
    if (!response.ok) throw new Error(`Request failed: ${response.status}`)
    // Translate query into the format expected by your API.
    return response.json()
  },
}

export const useProperties = defineAStore<PropertiesStore, PropertiesState>('properties', () => ({}), {
  resource: {
    repository: propertyRepository,
    collection: {
      initial: {
        filters: { insured: false },
        sort: { field: 'name', direction: 'asc' },
      },
      immediate: true,
    },
  },
})
```

For production, pass the query to your API; the example omits API-specific
serialization. Alternatively, `repository` may be a factory called with the
store once per store instance.

The collection initializes `filters` to `{}`, `sort` to `null`, `page` to `1`,
`itemsPerPage` to `10`, and `items` to `[]` unless configured otherwise.
`target` changes the result property. Existing state values are preserved,
including hydrated state; a conflicting action or getter is an error. Initial
filter and sort values are cloned for each store.

The default `load` mapping watches the criteria and calls
`repository.findAll({ filters, sort, page, itemsPerPage }, { signal })`.
It assigns the result to the collection target. The repository may ignore the
second argument, but accepting `signal` allows aborting obsolete work.
Changing filters resets `page` to 1 by default; set
`resetPageOnFilterChange: false` to disable this.

Initial loading is opt-in via `collection.immediate`; watching later changes
is always enabled. This avoids refetching hydrated data by default. Alternatively:

```ts
const store = useProperties()
await store.$resource?.refresh()
store.filters.insured = true
```

The optional `$resource` type reflects that not every store is configured.
Its `status` object is keyed by mapping name and contains `pending` and
`error`. This operational state is reactive but is not part of `$state`.
The explicit `defineAStore<PropertiesStore, PropertiesState>` types expose
the plugin-added state without casts at each use. The example uses a setup
store because the options-store overload requires its `state()` function to
return all properties in `PropertiesState`; here the subscriber adds them.
Register the subscriber before creating the store. These properties become
available when it runs, which may be deferred by its execution policy.

## Mappings

Mappings are keyed by name. `trigger` is `watch`, `action` (`before` or
`after`), or `manual`. `method` names the repository method. `args` receives
the store, an abort signal and, for action triggers, the action name, arguments
and optional result. `apply` receives the result and the same context.

```ts
resource: {
  repository: repository,
  mappings: {
    save: {
      trigger: { type: 'action', name: 'markSaved', phase: 'after' },
      method: 'save',
      args: ({ action, signal }) => [action?.args[0], { signal }],
      apply: (result, { store }) => { store.lastSaved = result },
      concurrency: 'parallel',
    },
    reload: {
      trigger: { type: 'manual' },
      method: 'findAll',
      args: ({ signal }) => [{ signal }],
      refresh: { intervalMs: 60_000 },
    },
  },
}
```

Action triggers observe the action; their asynchronous calls are **not**
awaited by the action and their errors do not cause its rollback. To make
the caller wait and propagate errors, explicitly await
`store.$resource?.refresh('save')` inside the action and use a `manual`
trigger instead.

Use `defineResourceMapping<Store, Repository>()` for compile-time checking of
the selected method, its arguments and its result. The application must
still supply the matching repository to the store.

Mappings can be configured globally through `createResourceSubscriber` and
overridden per store. The merge order is built-in collection mapping, global
mapping, then store mapping. An entry replaces the entire previous entry;
`false` disables it. Defaults for `debounceMs` and `concurrency` are merged
from global to store, then overridden by an individual mapping. All repository
methods must exist when the store is initialized.
The subscriber merges these options separately for each opted-in store without
changing the supplied configuration. If initialization fails, the error is
reported and the resource's partially installed state and resources are cleaned up.

`debounceMs` applies to automatic triggers. Manual `refresh()` runs
immediately and cancels any queued debounce for that mapping. Policies:

- `latest`: abort earlier requests and discard their results, even if the
  repository ignores the signal. This is the default for collection loading
  and mappings targeted by periodic refresh.
- `parallel`: run requests independently. This is the default for other mappings.
- `skip-while-running`: reuse the pending request.

The mapping targeted by `refresh.intervalMs` controls its concurrency, including
when `refresh.mapping` names a different mapping. A mapping-level concurrency
or configured default overrides the periodic `latest` default. Since concurrency
belongs to a mapping, this policy also applies when that mapping is invoked by
another trigger or manually.

Do not use `latest` or debounce for writes unless the application explicitly
accepts their consequences: aborting a request does not undo a server write.
Manual calls reject on errors and cancelled calls reject with `AbortError`.
Automatic errors update `status` and call `onError`, or are logged if no
handler was provided. Cancellation is not reported as an automatic error.

`refresh.intervalMs` periodically invokes the mapping, or the mapping named
by its optional `mapping` property. Timers, watchers and pending requests are
cleaned up on `$dispose()`.

## Request events

Each started request ends with exactly one event, published after the status is
updated and `apply` has run. The plugin never waits for listeners, and the
behavior of Pinia actions is unchanged.

| Constant | Event | Meaning |
|---|---|---|
| `RESOURCE_EVENTS.SUCCESS` | `resource:success` | The request and `apply` succeeded. |
| `RESOURCE_EVENTS.ERROR` | `resource:error` | `args`, the repository method or `apply` failed; the failure is in `event.error`. |
| `RESOURCE_EVENTS.CANCELLED` | `resource:cancelled` | The request was replaced (`latest`) or its store disposed. |

`event.scope` is the store id. `event.payload` is a `ResourceEventPayload`:
`mapping`, `operationId` (unique among the requests of a store instance) and,
for action triggers, `action`. Arguments and results are not published, but
anyone holding the registry can listen, and `event.error` is forwarded as is.
A request still waiting for its debounce delay has not started and emits
nothing. A reused `skip-while-running` request emits a single event.

Subscribe through the resource controller. The callback receives a typed
`ResourceEvent`, scoped to this specific store instance even when other stores
have the same id:

```ts
import { RESOURCE_EVENTS } from 'pinia-plugin-repository-store'

// In a component's setup
const unsubscribe = store.$resource?.onEvent(event => {
  if (event.name === RESOURCE_EVENTS.ERROR) {
    console.error(event.payload.mapping, event.error)
  }
})

// Call unsubscribe?.() to stop listening before the component is unmounted.
```

The returned unsubscribe function is idempotent. Subscriptions created in an
active Vue effect scope are automatically removed when that scope ends; outside
one, call the returned function explicitly. All remaining subscriptions are
removed on store disposal, before disposal cancels pending requests, so those
listeners do not receive the resulting cancellation events. Resetting the
store does not remove subscriptions. Synchronous callback errors and rejected
promises are logged; listeners are not awaited.

The shared event registry remains available for lower-level observers. When
using it directly, filter with `instanceId: getStoreInstanceId(store)` rather
than just the store id. Use a separate registry per application or SSR request.
Events are not retained: subscribe before triggering the operation. Work that
keeps a store consistent, such as reloading after a write, belongs in the
mapping or the store rather than in a component that may be unmounted:

```ts
apply: (_result, { store }) => {
  void store.$resource?.refresh('load').catch(() => {}) // reported in status.load.error
}
```

## SSR and snapshots

Intervals and immediate watchers do not start on the server. Load data
explicitly and await `$resource.refresh()` from the application's SSR
prefetch hook. Set `environment: 'server' | 'client'` on
`createResourceSubscriber` if automatic environment detection is unsuitable.
The subscriber's `execution` and `hydrationScheduler` options follow
`pinia-plugin-subscription`'s lifecycle policies.

The resource subscriber uses the subscription package's default order `9`.
The snapshots subscriber normally runs earlier at order `0` and captures
resource's synchronously added state at the end of plugin execution. Overrides,
deferred subscribers and later asynchronous state additions can change which
values the reset captures. The resource plugin does not itself implement `$reset`.
