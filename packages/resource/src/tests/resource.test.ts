import { createPinia, defineStore } from 'pinia'
import type { StoreGeneric } from 'pinia'
import { createPlugin } from 'pinia-plugin-subscription'
import { StateSnapshotsSubscriber } from 'pinia-plugin-state-snapshots'
import { createApp, createSSRApp, effectScope, h, nextTick, onServerPrefetch, ref } from 'vue'
import { renderToString } from '@vue/server-renderer'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createResourceSubscriber, RESOURCE_EVENTS } from '../index'
import { createEventsRegistry } from 'pinia-plugin-subscription/helpers'
import type { StoreEvent } from 'pinia-plugin-subscription/types'
import type { ResourceEvent, ResourceStoreOptions, ResourceSubscriberOptions } from '../types'

function install(resource?: ResourceStoreOptions, options: ResourceSubscriberOptions = {}) {
  const pinia = createPinia()
  pinia.use(createPlugin([createResourceSubscriber({ environment: 'client', ...options })]))
  const app = createApp({})
  app.use(pinia)
  const useStore = defineStore('resource', {
    state: () => ({ value: 0 }),
    actions: {
      update(value: number) {
        this.value = value
        return value * 2
      },
    },
    storeOptions: resource ? { resource } : undefined,
  })
  return { pinia, store: useStore(pinia), app }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail })
  return { promise, resolve, reject }
}

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('resource subscriber', () => {
  it('publishes the outcome of each request without its arguments or result', async () => {
    const eventsRegistry = createEventsRegistry()
    const pinia = createPinia()
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client', onError: () => {} })], { eventsRegistry }))
    createApp({}).use(pinia)
    const pending = [deferred<string>(), deferred<string>(), deferred<string>(), deferred<string>()]
    const save = vi.fn()
    pending.forEach(request => save.mockReturnValueOnce(request.promise))
    const useStore = defineStore('events', {
      state: () => ({ value: '' }),
      actions: { save(_value: string) {} },
      storeOptions: {
        resource: {
          repository: { save },
          mappings: {
            save: {
              trigger: { type: 'action', name: 'save' },
              method: 'save',
              args: ({ action }) => [action!.args[0]],
              apply: (result, { store }) => { store.value = result as string },
              concurrency: 'latest',
            },
          },
        },
      },
    })
    const events: unknown[] = []
    const listener = eventsRegistry.createSubscriber('listener')
    const record = (event: StoreEvent) => {
      events.push({
        name: event.name, scope: event.scope, payload: event.payload, error: event.error,
        pending: store.$resource!.status.save!.pending, value: store.value,
      })
    }
    Object.values(RESOURCE_EVENTS).forEach(name => listener.addSubscription(name, record))
    const store = useStore(pinia)
    const resourceEvents: ResourceEvent[] = []
    store.$resource!.onEvent(event => { resourceEvents.push(event) })

    store.save('secret')
    store.save('second')
    pending[1]!.resolve('saved')
    await vi.waitFor(() => expect(events).toHaveLength(2))
    const failure = new Error('refused')
    store.save('third')
    pending[2]!.reject(failure)
    await vi.waitFor(() => expect(events).toHaveLength(3))
    store.save('fourth')
    store.$dispose()
    await vi.waitFor(() => expect(events).toHaveLength(4))

    const payload = (operationId: number) => ({ mapping: 'save', action: 'save', operationId })
    expect(events).toMatchObject([
      { name: RESOURCE_EVENTS.CANCELLED, scope: 'events', payload: payload(1) },
      { name: RESOURCE_EVENTS.SUCCESS, payload: payload(2), pending: 0, value: 'saved' },
      { name: RESOURCE_EVENTS.ERROR, payload: payload(3), error: failure, pending: 0 },
      { name: RESOURCE_EVENTS.CANCELLED, payload: payload(4) },
    ])
    expect(events.map(event => (event as { payload: object }).payload)).toStrictEqual([1, 2, 3, 4].map(payload))
    expect(resourceEvents.map(event => event.name)).toEqual([
      RESOURCE_EVENTS.CANCELLED, RESOURCE_EVENTS.SUCCESS, RESOURCE_EVENTS.ERROR,
    ])
    expect(resourceEvents[2]!.error).toBe(failure)
    listener.unsubscribe()
  })

  it('isolates resource event listeners for store instances with the same id', async () => {
    const eventsRegistry = createEventsRegistry()
    const plugin = createPlugin([createResourceSubscriber()], { eventsRegistry })
    const firstPinia = createPinia()
    const secondPinia = createPinia()
    firstPinia.use(plugin)
    secondPinia.use(plugin)
    createApp({}).use(firstPinia)
    createApp({}).use(secondPinia)
    const useStore = defineStore('same-resource-id', {
      state: () => ({ value: 0 }),
      storeOptions: { resource: { repository: { findAll: () => [] }, collection: {} } },
    })
    const first = useStore(firstPinia)
    const second = useStore(secondPinia)
    const firstListener = vi.fn()
    const secondListener = vi.fn()
    const unsubscribe = first.$resource!.onEvent(firstListener)
    second.$resource!.onEvent(secondListener)

    await first.$resource!.refresh()
    await vi.waitFor(() => expect(firstListener).toHaveBeenCalledOnce())
    expect(secondListener).not.toHaveBeenCalled()
    await second.$resource!.refresh()
    await vi.waitFor(() => expect(secondListener).toHaveBeenCalledOnce())
    expect(firstListener).toHaveBeenCalledOnce()

    first.$reset()
    await first.$resource!.refresh()
    await vi.waitFor(() => expect(firstListener).toHaveBeenCalledTimes(2))
    unsubscribe()
    unsubscribe()
    await first.$resource!.refresh()
    expect(firstListener).toHaveBeenCalledTimes(2)
    first.$dispose()
    await second.$resource!.refresh()
    await vi.waitFor(() => expect(secondListener).toHaveBeenCalledTimes(2))
    second.$dispose()
  })

  it('removes scoped listeners on scope disposal and rejects subscriptions after store disposal', async () => {
    const { store } = install({ repository: { findAll: () => [] }, collection: {} })
    const resource = store.$resource!
    const listener = vi.fn()
    const scope = effectScope()
    const unsubscribe = scope.run(() => resource.onEvent(listener))!

    await resource.refresh()
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
    scope.stop()
    unsubscribe()
    await resource.refresh()
    expect(listener).toHaveBeenCalledOnce()

    resource.onEvent(listener)
    store.$dispose()
    expect(() => resource.onEvent(listener)).toThrow('Resource store has been disposed')
  })

  it('reports listener failures without affecting requests or other listeners', async () => {
    const { store } = install({ repository: { findAll: () => [] }, collection: {} })
    const resource = store.$resource!
    const syncError = new Error('sync listener failed')
    const asyncError = new Error('async listener failed')
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const listener = vi.fn()
    resource.onEvent(() => { throw syncError })
    resource.onEvent(async () => { throw asyncError })
    resource.onEvent(listener)

    await expect(resource.refresh()).resolves.toEqual([])
    await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(log).toHaveBeenCalledWith('[EventSubscription] Error consuming event:', asyncError))
    expect(log).toHaveBeenCalledWith('[EventSubscription] Error consuming event:', syncError)
    store.$dispose()
  })

  it('only enables configured stores and supports per-store repositories', async () => {
    const plain = install()
    expect(plain.store.$resource).toBeUndefined()
    const first = vi.fn().mockResolvedValue(['first'])
    const second = vi.fn().mockResolvedValue(['second'])
    const factory = vi.fn().mockReturnValueOnce({ findAll: first }).mockReturnValueOnce({ findAll: second })
    const resource = { repository: factory, collection: {} }
    const a = install(resource)
    const b = install(resource)
    await a.store.$resource!.refresh()
    await b.store.$resource!.refresh()
    expect(a.store.$state.items).toEqual(['first'])
    expect(b.store.$state.items).toEqual(['second'])
    expect(factory).toHaveBeenCalledTimes(2)
    a.store.$dispose()
    b.store.$dispose()
  })

  it('watches collection criteria, resets the page once and supports a custom target', async () => {
    const findAll = vi.fn().mockResolvedValue([{ id: 1 }])
    const { store } = install({
      repository: { findAll },
      collection: { initial: { filters: { insured: false } }, target: 'properties' },
    })
    expect(store.$state).toMatchObject({ filters: { insured: false }, sort: null, page: 1, itemsPerPage: 10, properties: [] })
    store.$state.page = 3
    store.$state.filters.insured = true
    await nextTick()
    await vi.waitFor(() => expect(store.$state.properties).toEqual([{ id: 1 }]))
    expect(store.$state.page).toBe(1)
    expect(findAll).toHaveBeenCalledTimes(1)
    expect(findAll.mock.calls[0]![0]).toMatchObject({ filters: { insured: true }, page: 1, itemsPerPage: 10 })
    expect(findAll.mock.calls[0]![1].signal).toBeInstanceOf(AbortSignal)
    store.$dispose()
  })

  it('preserves hydrated collection values and does not reload initially unless requested', async () => {
    const findAll = vi.fn().mockResolvedValue([])
    const pinia = createPinia()
    pinia.state.value.resource = { value: 0, filters: { insured: true }, sort: null, page: 2, itemsPerPage: 5, items: ['cached'] }
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client' })]))
    createApp({}).use(pinia)
    const useStore = defineStore('resource', {
      state: () => ({ value: 0 }),
      storeOptions: { resource: { repository: { findAll }, collection: { initial: { filters: { insured: false } } } } },
    })
    const store = useStore(pinia)
    await nextTick()
    expect(store.$state.items).toEqual(['cached'])
    expect(store.$state.filters).toEqual({ insured: true })
    expect(store.$state.page).toBe(2)
    expect(findAll).not.toHaveBeenCalled()
    store.$dispose()
  })

  it('exposes collection state in setup stores and keeps hydrated values', async () => {
    const pinia = createPinia()
    pinia.state.value.setup = { value: 3, filters: { insured: true }, sort: 'name', page: 2, itemsPerPage: 5, items: ['cached'] }
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client' })]))
    createApp({}).use(pinia)
    const useStore = defineStore('setup', () => ({ value: ref(0) }), {
      storeOptions: { resource: { repository: { findAll: async () => ['loaded'] }, collection: {} } },
    })
    const store = useStore(pinia)
    expect(store.$state.filters).toEqual({ insured: true })
    expect(store.$state.items).toEqual(['cached'])
    await store.$resource!.refresh()
    expect(store.$state.items).toEqual(['loaded'])
    store.$dispose()
  })

  it('applies only the latest result even when the repository ignores abort', async () => {
    const first = deferred<string[]>()
    const second = deferred<string[]>()
    const findAll = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { store } = install({ repository: { findAll }, collection: {} })
    const p1 = expect(store.$resource!.refresh()).rejects.toMatchObject({ name: 'AbortError' })
    const p2 = store.$resource!.refresh()
    expect(findAll.mock.calls[0]![1].signal.aborted).toBe(true)
    await p1
    second.resolve(['new'])
    await p2
    first.resolve(['old'])
    await nextTick()
    expect(store.$state.items).toEqual(['new'])
    expect(store.$resource!.status.load!.pending).toBe(0)
    store.$dispose()
  })

  it('lets store defaults override the collection concurrency policy', async () => {
    const first = deferred<string[]>()
    const second = deferred<string[]>()
    const findAll = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { store } = install({
      repository: { findAll },
      collection: {},
      defaults: { concurrency: 'parallel' },
    })
    const p1 = store.$resource!.refresh()
    const p2 = store.$resource!.refresh()
    expect(findAll.mock.calls[0]![1].signal.aborted).toBe(false)
    second.resolve(['second'])
    first.resolve(['first'])
    await Promise.all([p1, p2])
    expect(store.$state.items).toEqual(['first'])
    store.$dispose()
  })

  it('debounces watch triggers and cleans pending work on dispose', async () => {
    vi.useFakeTimers()
    const findAll = vi.fn().mockResolvedValue([])
    const { store } = install({
      repository: { findAll },
      collection: {},
      defaults: { debounceMs: 200 },
    })
    store.$state.page = 2
    await nextTick()
    store.$state.page = 3
    await nextTick()
    await vi.advanceTimersByTimeAsync(199)
    expect(findAll).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(findAll).toHaveBeenCalledTimes(1)
    store.$state.page = 4
    await nextTick()
    store.$dispose()
    await vi.advanceTimersByTimeAsync(300)
    expect(findAll).toHaveBeenCalledTimes(1)
  })

  it('invalidates an in-flight collection request as soon as criteria change during debounce', async () => {
    vi.useFakeTimers()
    const gate = deferred<string[]>()
    const findAll = vi.fn().mockReturnValueOnce(gate.promise).mockResolvedValue(['new'])
    const { store } = install({
      repository: { findAll },
      collection: {},
      defaults: { debounceMs: 200 },
    })
    const old = expect(store.$resource!.refresh()).rejects.toMatchObject({ name: 'AbortError' })
    store.$state.page = 2
    await nextTick()
    expect(findAll.mock.calls[0]![1].signal.aborted).toBe(true)
    gate.resolve(['old'])
    await old
    expect(store.$state.items).toEqual([])
    await vi.advanceTimersByTimeAsync(200)
    expect(store.$state.items).toEqual(['new'])
    store.$dispose()
  })

  it('does not apply pending results after disposal', async () => {
    const gate = deferred<string[]>()
    const findAll = vi.fn().mockReturnValue(gate.promise)
    const { store } = install({ repository: { findAll }, collection: {} })
    const promise = expect(store.$resource!.refresh()).rejects.toMatchObject({ name: 'AbortError' })
    store.$dispose()
    expect(findAll.mock.calls[0]![1].signal.aborted).toBe(true)
    await promise
    gate.resolve(['late'])
    await nextTick()
    expect(store.$state.items).toEqual([])
  })

  it('triggers action mappings after success and surfaces manual errors', async () => {
    const save = vi.fn().mockResolvedValue('saved')
    const failure = new Error('network')
    const fail = vi.fn().mockRejectedValue(failure)
    const { store } = install({
      repository: { save, fail },
      mappings: {
        save: {
          trigger: { type: 'action', name: 'update', phase: 'after' },
          method: 'save',
          args: ({ action }) => [action?.args[0], action?.result],
        },
        fail: { trigger: { type: 'manual' }, method: 'fail' },
      },
    })
    expect(store.update(3)).toBe(6)
    await vi.waitFor(() => expect(save).toHaveBeenCalledWith(3, 6))
    await expect(store.$resource!.refresh('fail')).rejects.toBe(failure)
    expect(store.$resource!.status.fail!.error).toBe(failure)
    store.$dispose()
  })

  it('does not execute after-action mappings when the action throws', async () => {
    const save = vi.fn()
    const pinia = createPinia()
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client' })]))
    createApp({}).use(pinia)
    const useStore = defineStore('failure', {
      state: () => ({}),
      actions: { update() { throw new Error('action failed') } },
      storeOptions: {
        resource: {
          repository: { save },
          mappings: { save: { trigger: { type: 'action', name: 'update', phase: 'after' }, method: 'save' } },
        },
      },
    })
    const store = useStore(pinia)
    expect(() => store.update()).toThrow('action failed')
    await nextTick()
    expect(save).not.toHaveBeenCalled()
    store.$dispose()
  })

  it('merges mapping options by name and allows disabling global mappings', async () => {
    const first = vi.fn().mockResolvedValue(1)
    const second = vi.fn().mockResolvedValue(2)
    const { store } = install({
      repository: { first, second },
      mappings: {
        remove: false,
        load: { trigger: { type: 'manual' }, method: 'second' },
      },
    }, {
      mappings: {
        remove: { trigger: { type: 'manual' }, method: 'first' },
        load: { trigger: { type: 'manual' }, method: 'first' },
      },
    })
    await expect(store.$resource!.refresh()).resolves.toBe(2)
    await expect(store.$resource!.refresh('remove')).rejects.toThrow('Unknown resource mapping')
    expect(first).not.toHaveBeenCalled()
    store.$dispose()
  })

  it('merges subscriber defaults per store without mutating either configuration', async () => {
    vi.useFakeTimers()
    const findAll = vi.fn().mockResolvedValue([])
    const globalOptions: ResourceSubscriberOptions = {
      environment: 'client',
      defaults: Object.freeze({ debounceMs: 300, concurrency: 'parallel' }),
    }
    const resource: ResourceStoreOptions = {
      repository: { findAll },
      collection: {},
      defaults: Object.freeze({ debounceMs: 50 }),
    }
    const unconfigured = install(undefined, Object.freeze(globalOptions))
    expect(unconfigured.store.$resource).toBeUndefined()
    const { store } = install(Object.freeze(resource), Object.freeze(globalOptions))
    store.$state.page = 2
    await nextTick()
    await vi.advanceTimersByTimeAsync(49)
    expect(findAll).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(findAll).toHaveBeenCalledOnce()
    expect(globalOptions.defaults).toEqual({ debounceMs: 300, concurrency: 'parallel' })
    expect(resource.defaults).toEqual({ debounceMs: 50 })
    unconfigured.store.$dispose()
    store.$dispose()
  })

  it('still reports invalid subscriber defaults when a store overrides them', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = install({
      repository: { findAll: () => [] },
      collection: {},
      defaults: { debounceMs: 50 },
    }, { defaults: { debounceMs: -1 } })
    expect(store.$resource).toBeUndefined()
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('default debounceMs') }))
    store.$dispose()
    log.mockRestore()
  })

  it('skips overlapping operations when configured', async () => {
    const gate = deferred<number>()
    const load = vi.fn().mockReturnValue(gate.promise)
    const { store } = install({
      repository: { load },
      mappings: { load: { trigger: { type: 'manual' }, method: 'load', concurrency: 'skip-while-running' } },
    })
    const first = store.$resource!.refresh()
    const second = store.$resource!.refresh()
    expect(load).toHaveBeenCalledTimes(1)
    gate.resolve(4)
    expect(await Promise.all([first, second])).toEqual([4, 4])
    store.$dispose()
  })

  it('runs periodic refresh only on the client and stops on disposal', async () => {
    vi.useFakeTimers()
    const poll = vi.fn().mockResolvedValue([])
    const config: ResourceStoreOptions = {
      repository: { poll },
      mappings: { load: { trigger: { type: 'manual' }, method: 'poll', refresh: { intervalMs: 100 } } },
    }
    const client = install(config)
    const server = install(config, { environment: 'server' })
    await vi.advanceTimersByTimeAsync(200)
    expect(poll).toHaveBeenCalledTimes(2)
    await server.store.$resource!.refresh()
    expect(poll).toHaveBeenCalledTimes(3)
    client.store.$dispose()
    server.store.$dispose()
    await vi.advanceTimersByTimeAsync(200)
    expect(poll).toHaveBeenCalledTimes(3)
  })

  it('uses latest by default for periodic refresh targets', async () => {
    vi.useFakeTimers()
    const first = deferred<string[]>()
    const second = deferred<string[]>()
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { store } = install({
      repository: { fetch },
      mappings: {
        poll: { trigger: { type: 'manual' }, method: 'fetch', refresh: { intervalMs: 100, mapping: 'reload' } },
        reload: {
          trigger: { type: 'manual' },
          method: 'fetch',
          args: ({ signal }) => [{ signal }],
          apply: (result, { store }) => { store.value = result.length },
        },
      },
    })

    await vi.advanceTimersByTimeAsync(200)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0]![0].signal.aborted).toBe(true)

    second.resolve(['new'])
    await vi.waitFor(() => expect(store.value).toBe(1))
    first.resolve(['old'])
    await nextTick()
    expect(store.value).toBe(1)
    store.$dispose()
  })

  it('allows a periodic refresh target to override latest', async () => {
    vi.useFakeTimers()
    const first = deferred<string[]>()
    const second = deferred<string[]>()
    const fetch = vi.fn().mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    const { store } = install({
      repository: { fetch },
      mappings: {
        poll: { trigger: { type: 'manual' }, method: 'fetch', refresh: { intervalMs: 100, mapping: 'reload' } },
        reload: {
          trigger: { type: 'manual' },
          method: 'fetch',
          args: ({ signal }) => [{ signal }],
          concurrency: 'parallel',
        },
      },
    })

    await vi.advanceTimersByTimeAsync(200)
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch.mock.calls[0]![0].signal.aborted).toBe(false)
    store.$dispose()
  })

  it('supports awaited server prefetch without starting immediate watches', async () => {
    const findAll = vi.fn().mockResolvedValue(['server item'])
    const pinia = createPinia()
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'server' })]))
    const useStore = defineStore('server-resource', {
      state: () => ({}),
      storeOptions: { resource: { repository: { findAll }, collection: { immediate: true } } },
    })
    const app = createSSRApp({
      setup() {
        const store = useStore(pinia)
        onServerPrefetch(() => store.$resource!.refresh())
        return () => h('div', String(store.$state.items.length))
      },
    })
    app.use(pinia)
    await expect(renderToString(app)).resolves.toContain('1')
    expect(findAll).toHaveBeenCalledTimes(1)
    expect(pinia.state.value['server-resource']!.items).toEqual(['server item'])
    useStore(pinia).$dispose()
  })

  it('refreshes a configured alternative mapping and reports automatic failures', async () => {
    vi.useFakeTimers()
    const fetch = vi.fn().mockRejectedValue(new Error('offline'))
    const onError = vi.fn()
    const { store } = install({
      repository: { fetch },
      mappings: {
        load: { trigger: { type: 'manual' }, method: 'fetch', refresh: { intervalMs: 100, mapping: 'reload' } },
        reload: { trigger: { type: 'manual' }, method: 'fetch' },
      },
    }, { onError })
    await vi.advanceTimersByTimeAsync(100)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'offline' }), { store, mapping: 'reload' })
    expect(store.$resource!.status.reload!.error).toMatchObject({ message: 'offline' })
    store.$dispose()
  })

  it('reports invalid configuration without replacing existing store members', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { store } = install({ repository: {}, collection: {} })
    expect(store.$resource).toBeUndefined()
    expect(store.$state).toEqual({ value: 0 })
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('findAll') }))
    store.$dispose()
  })

  it('cleans partially initialized resource state and timers before later subscribers run', async () => {
    vi.useFakeTimers()
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const findAll = vi.fn().mockResolvedValue([])
    const laterInvoke = vi.fn().mockReturnValue(true)
    const pinia = createPinia()
    pinia.state.value['partial-resource'] = { value: 1, filters: { insured: true } }
    const resourceSubscriber = createResourceSubscriber({ environment: 'client' })
    pinia.use(createPlugin([resourceSubscriber, { name: 'later', invoke: laterInvoke }]))
    createApp({}).use(pinia)
    const useStore = defineStore('partial-resource', {
      state: () => ({ value: 0 }),
      storeOptions: {
        resource: {
          repository: { findAll },
          collection: {},
          mappings: {
            poll: { trigger: { type: 'manual' }, method: 'findAll', refresh: { intervalMs: 100 } },
            invalid: { trigger: { type: 'watch', select: () => { throw new Error('invalid selector') } }, method: 'findAll' },
          },
        },
      },
    })
    const store = useStore(pinia)
    expect(resourceSubscriber.getStoreInstance(store)).toBeUndefined()
    expect(store.$resource).toBeUndefined()
    expect(store.$state).toEqual({ value: 1, filters: { insured: true } })
    expect(laterInvoke).toHaveBeenCalledOnce()
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: 'invalid selector' }))
    await vi.advanceTimersByTimeAsync(200)
    expect(findAll).not.toHaveBeenCalled()
    store.$dispose()
    log.mockRestore()
    warn.mockRestore()
  })

  it('rejects collection properties that collide with store actions', () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const pinia = createPinia()
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client' })]))
    createApp({}).use(pinia)
    const useStore = defineStore('collision', {
      state: () => ({}),
      actions: { filters() { return 'existing' } },
      storeOptions: { resource: { repository: { findAll: () => [] }, collection: {} } },
    })
    const store = useStore(pinia)
    expect(store.filters()).toBe('existing')
    expect(store.$resource).toBeUndefined()
    expect(store.$state).toEqual({})
    expect(log).toHaveBeenCalledWith(expect.objectContaining({ message: expect.stringContaining('filters') }))
    store.$dispose()
  })

  it('exposes reset subscriptions to resource and captures its collection state', () => {
    const pinia = createPinia()
    const onReset = vi.fn()
    const repository = vi.fn((store: StoreGeneric) => {
      expect(store.$onResetStore).toBeTypeOf('function')
      store.$onResetStore(onReset)
      return { findAll: () => [] }
    })
    pinia.use(createPlugin([createResourceSubscriber({ environment: 'client' }), StateSnapshotsSubscriber]))
    createApp({}).use(pinia)
    const useStore = defineStore('snapshot-resource', {
      state: () => ({ value: 0 }),
      storeOptions: {
        overrideReset: true,
        resource: { repository, collection: {} },
      },
    })
    const store = useStore(pinia)
    store.$state.page = 4
    store.$reset()
    expect(store.$state.page).toBe(1)
    expect(onReset).toHaveBeenCalledOnce()
    store.$dispose()
  })
})
