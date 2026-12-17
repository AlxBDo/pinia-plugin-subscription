# Testing plugins

Test a plugin through observable behavior: whether the subscriber is invoked,
what it changes on a store, and how its callbacks respond to actions or
mutations. Vitest can run these tests with a real Pinia instance.

## Test subscriber registration

Pinia applies its plugins after it is installed into a Vue app. Install the
Pinia instance before creating the store in the test:

```ts
import { createApp } from 'vue'
import { createPinia, defineStore } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { createPluginSubscriber } from 'pinia-plugin-subscription/helpers'
import { describe, expect, it } from 'vitest'

const useCounterStore = defineStore('counter', {
  state: () => ({ count: 0 }),
})

describe('counter subscriber', () => {
  it('runs when the store is registered', () => {
    const invokedStoreIds: string[] = []
    const subscriber = createPluginSubscriber('counter-plugin', context => {
      invokedStoreIds.push(context.store.$id)
      return true
    })
    const pinia = createPinia()
    const app = createApp({})

    pinia.use(createPlugin([subscriber]))
    app.use(pinia)

    try {
      const store = useCounterStore(pinia)
      expect(invokedStoreIds).toEqual(['counter'])
      expect(store.$id).toBe('counter')
    } finally {
      app.unmount()
    }
  })
})
```

Add focused tests for the behavior your plugin promises. For example:

- `storeOptions` enables or disables the plugin for a store;
- state extensions and action/mutation callbacks behave as expected;
- `hydrate()` and `afterHydration()` run in the correct order;
- environment and deferred-hydration policies prevent execution at the wrong
  time;
- event consumers handle expected payloads and store disposal.

Prefer asserting public effects over internal subscriber fields. Use a fresh
Pinia instance for each test, and unmount the test app to clean up
application-scoped subscriptions.

## Type tests

For TypeScript plugins, add type tests for public option augmentation and
custom `EnhancedStore` methods used through `getStoreInstance()`. Keep these
tests separate from runtime behavior tests so type regressions are clear.

## Commands in this repository

From the package repository:

- `npm test -- --run` runs the Vitest suite once, including `*.test-d.ts`
  type tests.
- `npm run build` runs tests and builds the core library and workspace
  packages.
- `npm run build:demo` production-builds the example application.
- `npm run dev` starts the demo app; `npm run dev:ssr` starts its SSR server.
- `npm run check:leaks` checks built artifacts for imports from
  non-peer dependencies. It is also run during the build.

The dependency leak check is intended for package maintainers: published
artifacts should reference only peer dependencies (`pinia`, `vue`) and Node
builtins.
