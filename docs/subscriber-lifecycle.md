# Subscriber execution and hydration

Subscribers can declare where they run and whether client execution waits for
hydration. Put this policy on the subscriber when it differs from the defaults
for the whole plugin.

## Execution options

`PluginExecutionOptions` supports:

- `environment: 'both' | 'client' | 'server'` to restrict the runtime
  environment.
- `hydration: 'immediate' | 'defer'` to run immediately or defer client
  execution until after hydration.
- `order: number` to control order; lower numbers run first. The default is
  `9`, and subscribers with the same order keep their declaration order.

An object subscriber can set the policy directly:

```ts
import { nextTick } from 'vue'
import { createPluginSubscriber } from 'pinia-plugin-subscription/helpers'

export const browserSubscriber = createPluginSubscriber(
  'browser-plugin',
  () => true,
  {
    execution: { environment: 'client', hydration: 'defer' },
    hydrationScheduler: run => nextTick(run),
    hydrate: () => {
      // Browser-only initialization.
    },
  }
)
```

For an enhanced-store subscriber, pass execution settings to its constructor
or override its lifecycle hooks:

```ts
import { nextTick } from 'vue'
import {
  EnhancedStore,
  EnhancedStoreSubscriber,
} from 'pinia-plugin-subscription/helpers'

class BrowserStore extends EnhancedStore {
  protected static override _requiredKeysValidation: false = false
}

class BrowserSubscriber extends EnhancedStoreSubscriber<BrowserStore> {
  constructor() {
    super('browser-plugin', BrowserStore, {
      executionOptions: { environment: 'client', hydration: 'defer' },
      hydrationScheduler: run => nextTick(run),
    })
  }
}
```

`hydrate()` completes before `afterHydration()` runs. These hooks may return a
promise; the orchestrator waits for it according to the subscriber's
execution policy.

## Defaults from `createPlugin()`

`createPlugin()` can provide shared execution and scheduling defaults, or
overrides by subscriber name:

```ts
import { nextTick } from 'vue'
import { createPlugin } from 'pinia-plugin-subscription'

pinia.use(createPlugin([browserSubscriber], {
  execution: { environment: 'client', hydration: 'defer' },
  hydrationScheduler: run => nextTick(run),
  subscriberExecution: {
    'browser-plugin': { order: 0 },
  },
}))
```

The plugin options also accept `runtimeEnvironment: 'server' | 'client'` to
declare the runtime for the whole Pinia plugin.

## SSR and Nuxt guidance

Use `hydration: 'defer'` for code that depends on browser APIs, client-side
cookies, `localStorage`, the DOM, or state that must be available only after
the app is mounted. Use `execution.environment: 'server'` for subscribers
that should run only during server-side rendering.

Avoid accessing `window`, `document`, `localStorage`, or `matchMedia` at
module scope or during store setup when the code may run on the server. Keep
browser-specific initialization in `hydrate()` or `afterHydration()` and
guard it with an environment check when needed.

```js
const browserSubscriber = {
  name: 'browser-plugin',
  execution: { environment: 'client', hydration: 'defer' },
  hydrate: (context) => {
    const saved = localStorage.getItem('demo')
    if (saved) {
      context.store.$patch({ value: JSON.parse(saved) })
    }
  },
  invoke: () => true,
}
```

For a complete server-and-client hydration example, see the
[demo documentation](../demo/README.md).
