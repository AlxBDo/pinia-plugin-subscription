# Demo

Runnable Vite example of a plugin built on `pinia-plugin-subscription`.

```bash
npm run dev       # client-rendered SPA
npm run dev:ssr   # Vue SSR with client hydration
```

Both modes resolve the subscription, resource, devtools and state-snapshots packages to their workspace sources (see `vite.demo.config.ts`); `tsconfig.app.json` mirrors those aliases for type checking, and `demo/tsconfig.json` makes them available to editors. No build is required and edits are hot-reloaded. In SSR mode, every request creates a fresh Vue app, Pinia instance, tracer registry, and demo hydration subscribers. A server-only subscriber asynchronously prepares request data (language from the `Accept-Language` header, path, render time); the server waits for its `hydrate()` hook before rendering and serializing Pinia state. A client-only subscriber with `hydration: 'defer'` then fills browser-only data (time zone, viewport, color scheme) after hydration. Both target the same store, and the plugin skips each one in the other environment; a timeline in the page shows which environment performed each step. The in-memory loader stands in for a request-scoped database or API call. The client traces are shown in the in-page panel (`Alt+Shift+P`); in SSR mode the server traces are embedded in the page and appear in the same panel.

Use the example selector to switch between rollback, enhanced-store, hydration,
and lists demonstrations. The selector uses buttons and indicates the active example.

The local, git-ignored lists experiment uses `pinia-plugin-repository-store` to load its
collection from `/api/demo/lists`; additions and deletions are store actions
mapped to the repository, which reload the store once they succeed. The
component listens to the resource events through the events registry provided by
the application. In the lists component, reset also deletes all lists from the
demo API through an explicitly registered reset callback; the operation affects
every client of that server. Deletion errors are displayed in the component,
and the local reset is not rolled back if deletion fails. The callback is
unregistered when the component unmounts. The API is a Vite middleware for SPA, SSR and preview. Its
seeded data is shared by clients of that server process, survives page reloads,
and is lost when the server restarts. It is a demo only: it has no authentication
or durable storage and must not be exposed as a real backend. SSR does not
fetch the lists; loading starts in the browser after the store is created.

| Use case | Files | Documentation |
| --- | --- | --- |
| Class-based plugin (`EnhancedStoreSubscriber` + `EnhancedStore`) | `plugins/DemoPluginClass.ts`, `core/DemoStore.ts` | [Enhanced store subscriber](../docs/enhanced-store-subscriber.md) |
| Plain-object plugin (`createPluginSubscriber`) | `plugins/demoPluginObject.ts` | [Create a subscriber](../docs/create-plugin-subscriber.md) |
| Environment-aware hydration (server + browser on one store) | `plugins/demoPluginEnvironmentHydration.ts`, `core/VisitorEnvironmentStore.ts`, `stores/visitor-environment.ts`, `components/HydrationEnvironmentExample.vue`, `entry-server.ts` | [Subscriber execution and hydration](../docs/subscriber-lifecycle.md) |
| Typed plugin options | `types/plugin.ts` | [Enhanced store subscriber](../docs/enhanced-store-subscriber.md#type-per-store-options) |
| State rollback (`rollbackAfterFailure`, `$rollbackAfterFailure`) | `stores/rollback-snapshot.ts`, `components/Example.vue` | [Using plugins](../docs/using-plugins.md#state-rollback-on-action-failure) |
| Plugin-enhanced store (`defineAStoreCtx`) | `stores/enhanced-store.ts`, `components/EnhancedExample.vue` | [Using plugins](../docs/using-plugins.md#using-plugin-added-features-at-definition-time-defineastorectx) |
| Registration and tracing | `app.ts` | [Tracing](../packages/devtools/docs/tracing.md) |
| In-memory lists API | `server/listsApi.ts` | [Resource plugin](../packages/resource/README.md) |

Files under `**/experiment` are local scratch space and are git-ignored.
