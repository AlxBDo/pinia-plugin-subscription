# Events and tracing

`pinia-plugin-subscription` can emit structured trace events and exposes a
shared event registry for plugin-specific events. Event production is
separate from event consumption: without an observer, diagnostics are inactive.

## Trace events

Use the protected `trace()` and `traceError()` methods from an
`EnhancedStore` subclass:

```ts
import { EnhancedStore } from 'pinia-plugin-subscription/helpers'

class CartStore extends EnhancedStore {
  reportItems(): void {
    this.trace(
      'cart:items',
      this.store.$id,
      () => ({ items: this.state.items }),
      'cart:items'
    )
  }
}
```

The first argument is a human-readable label. By default, `_name` is prefixed
to the label and the normalized label becomes the namespace. Provide an
explicit namespace or set
`this.traceOptions.prefixLabelWithName = false` to customize that behavior.
Prefer a payload factory so data is created only when a listener consumes the
event.

To consume diagnostic events, pass a shared event registry through
`createPlugin()`; the `pinia-plugin-subscription-devtools` package provides
`createTracerRegistry()` and listener filtering. See its
[Tracing guide](../packages/devtools/docs/tracing.md) for filtering,
redaction, production safety, and error reporting.

## Store event subscriptions

`EnhancedStore` subclasses can register callbacks with the protected
`addEventSubscription(eventName, consumer, options?)` method. Events use the
store ID as their default scope and are restricted to the Pinia store
instance that registered them. Optional `scope`, `source`, `instanceId`, and
`payload` criteria filter by equality when truthy; an enhanced store always
sets `instanceId` to its own instance.

The consumer receives an event with `name`, `scope`, `instanceId`, `source`,
and an optional lazy `payload()` function. Action events use these payloads:

| Event | Payload |
| --- | --- |
| `STORE_EVENTS.ACTION_BEFORE` | `{ action, args, invocationKey, actionId, groupId }` before the action runs. |
| `STORE_EVENTS.ACTION_AFTER` | `{ action, result, invocationKey, actionId, groupId }` after a successful action. |
| `STORE_EVENTS.ACTION_ON_ERROR` | `{ action, error, invocationKey, actionId, groupId }` when an action fails. |
| `STORE_EVENTS.ACTION_ERROR` | `{ action, error, invocationKey, actionId, groupId }` if action-subscription processing or outcome callback registration fails. |

When a store has an event subscriber, `invocationKey` is a symbol correlating
events from one action call; otherwise it may be `undefined`. Action events
can be received without a `storeOnActionSubscription`. Outcome events are
not emitted after store disposal.

Consumers run synchronously; returned promises are not awaited. Thrown
errors and rejections are reported to `console.error`, and do not interrupt
other event consumers.

```ts
import { EnhancedStore, STORE_EVENTS } from 'pinia-plugin-subscription/helpers'

class ActionObserver extends EnhancedStore {
  protected static override _requiredKeysValidation: false = false

  protected override init(): void {
    this.addEventSubscription(STORE_EVENTS.ACTION_BEFORE, event => {
      const payload = event.payload?.()
      if (payload) {
        console.log(payload.action, payload.args, payload.invocationKey)
      }
    })
  }
}
```

Install the wrapper through `EnhancedStore.customizeStore()` (as
`EnhancedStoreSubscriber` does) and define `storeOptions` on participating
stores. Custom factories must preserve the instance initialization and
disposal setup.
