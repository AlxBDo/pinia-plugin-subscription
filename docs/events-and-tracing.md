# Events and tracing

`pinia-plugin-subscription` emits generic events and exposes a shared event
registry for plugin-specific events. Event production is
separate from event consumption: without an observer, diagnostics are inactive.

## Publishing events

Use the protected `emit()` and `reportError()` methods from an
`EnhancedStore` or `StoreSubscriber` subclass:

```ts
import { EnhancedStore } from 'pinia-plugin-subscription/helpers'

class CartStore extends EnhancedStore {
  reportItems(): void {
    this.emit(
      this._store,
      'debug:cart:items',
      () => ({ items: this.state.items })
    )
  }
}
```

`emit(store, name, payload?)` uses the complete event name and returns whether
the event was delivered. `reportError(store, name, error, payload?)` emits an
error event through the same path or calls `console.error(error)` when no
event observer accepts it. The store determines both the scope (`store.$id`)
and the instance identity. Prefer a payload factory so data is created only
when consumed.
Plain subscribers can use `createEventPublisher(registry, { source, store })`
and `publisher.emit(name, payload?)` instead.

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
and an optional `payload` (a value or lazy factory). Error events have
`payloadFormat: 'error'` and an `error` field; ordinary publisher events use
`payloadFormat: 'data'`. Class-based subscription callbacks receive a typed
`StoreEvent`; check the payload shape before using event-specific fields.
Action events use these payloads:

| Event | Payload |
| --- | --- |
| `STORE_EVENTS.ACTION_BEFORE` | `{ action, args, invocationKey, actionId, operation }` before the action runs. |
| `STORE_EVENTS.ACTION_AFTER` | `{ action, result, invocationKey, actionId, operation }` after a successful action. |
| `STORE_EVENTS.ACTION_ON_ERROR` | `{ action, error, invocationKey, actionId, operation }` when an action fails. |
| `STORE_EVENTS.ACTION_ERROR` | `{ action, error, invocationKey, actionId, operation }` if action-subscription processing or outcome callback registration fails. |

`operation` contains `{ kind, sequence, action }` for action events. Devtools
derive trace groups from these facts; `groupId` is not part of core action
payloads. Operation boundaries are emitted as `debug:operation:start` and
`debug:operation:end`, with a store instance and an `operation` payload.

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
      const payload = typeof event.payload === 'function' ? event.payload() : event.payload
      if (payload && !Array.isArray(payload)) {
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
