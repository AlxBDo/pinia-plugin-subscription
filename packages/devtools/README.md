# pinia-plugin-subscription-devtools

Debugging tools for [`pinia-plugin-subscription`](https://github.com/AlxBDo/pinia-plugin-subscription) and the Pinia plugins built on it: a trace registry with filtered listeners, a per-store journal, payload redaction and an in-page trace panel.

`pinia-plugin-subscription` emits generic events; devtools derive traces and groups from them. Install this package, usually as a development dependency, to consume them. It is never installed or loaded automatically.

Upgrading from `pinia-plugin-subscription` 0.2.1? See the
[migration guide](https://github.com/AlxBDo/pinia-plugin-subscription/blob/main/docs/migration-0.2.1-to-1.0.0.md#debugging-and-tracing)
for the replacement of debug-name configuration.

## Installation

```bash
npm install -D pinia-plugin-subscription-devtools
```

Peer dependencies: `pinia-plugin-subscription` and `vue` (3.x).

## Quick start

```ts
import { createPlugin } from 'pinia-plugin-subscription'
import { createTraceDevtools } from 'pinia-plugin-subscription-devtools'

const { registry } = createTraceDevtools()

pinia.use(createPlugin(subscribers, { eventsRegistry: registry.eventsRegistry }))
```

In a development browser, `createTraceDevtools()` mounts the in-page panel (`Alt+Shift+P`). Nothing is mounted on the server or in production builds. To keep the package out of production bundles, load it with a dynamic import behind a development check.

Plugins can publish generic `debug:` events using the core's `createEventPublisher`; they do not need to depend on devtools.

For custom listeners, filtering, redaction, the journal, SSR traces and error reporting, use `createTracerRegistry()` and see the [Tracing documentation](./docs/tracing.md).

## Exports

| Export | Purpose |
| --- | --- |
| `createTraceDevtools(options?)` | Journal registry with redacted payloads, SSR snapshot import and the in-page panel |
| `createTracerRegistry(options?)` | Registry of listeners, journal and `eventsRegistry` for `createPlugin()` |
| `mountTraceDevtools(registry, options?)` | Mounts the in-page panel on a registry with a journal |
| `Tracer` | Class emitting events, created by the registry |
| `stringifyTraceSnapshot(snapshot)` | HTML-safe JSON of a journal snapshot, to carry server traces to the browser |
| `defaultRedactedKeys`, `getTraceGroupName`, `traceGroups` | Redaction keys and group naming helpers |

## License

MIT
