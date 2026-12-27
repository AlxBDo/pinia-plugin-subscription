import { EnhancedStore } from 'pinia-plugin-subscription/helpers'
import { effectScope, reactive, watch } from 'vue'
import type { EffectScope } from 'vue'
import type {
  ResourceAction,
  ResourceContext,
  ResourceController,
  ResourceMapping,
  ResourceStatus,
} from '../types'
import type { ResolvedResourceStoreOptions } from '../types/internal'
import { ResourceCollection } from '../collection/ResourceCollection'
import { assertResourceKey } from '../validation'

interface RunningMapping {
  sequence: number
  controllers: Set<AbortController>
  current?: Promise<unknown>
  timer?: ReturnType<typeof setTimeout>
}

function assertDelay(value: number | undefined, name: string, allowZero = true): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 2_147_483_647 || (!allowZero && value === 0))) {
    throw new TypeError(`${name} must be ${allowZero ? 'a non-negative' : 'a positive'} finite timer delay`)
  }
}

export class ResourceStore extends EnhancedStore {
  protected override _name = 'ResourceStore'
  protected static override _requiredKeys = ['resource']
  private readonly scope: EffectScope = effectScope(true)
  private readonly mappings = new Map<string, ResourceMapping>()
  private readonly running = new Map<string, RunningMapping>()
  private readonly timers: ReturnType<typeof setInterval>[] = []
  private readonly statuses = reactive<Record<string, ResourceStatus>>(Object.create(null))
  private collection?: ResourceCollection
  private repository!: object
  private disposed = false
  private controllerInstalled = false
  private get config(): ResolvedResourceStoreOptions {
    const config = this.options?.resource
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new TypeError('Invalid resource options')
    return config
  }

  private get server(): boolean {
    return (this.config.environment ?? (typeof window === 'undefined' ? 'server' : 'client')) === 'server'
  }

  protected override init(): void {
    super.init()
    this.onDispose(() => this.dispose())
    try {
      this.repository = typeof this.config.repository === 'function'
        ? this.config.repository(this._store)
        : this.config.repository
      if (!this.repository || typeof this.repository !== 'object') {
        throw new TypeError('A resource repository must be an object')
      }
      if ('$resource' in this._store) throw new TypeError('Store already defines $resource')
      this.collection = ResourceCollection.create(
        this.config.collection,
        this._store,
        this.state,
        this.config.defaults?.concurrency,
      )
      if (this.config.onError !== undefined && typeof this.config.onError !== 'function') {
        throw new TypeError('Resource onError must be a function')
      }
      this.configureMappings()
      this.collection?.initialize()
      const controller: ResourceController = {
        status: this.statuses,
        refresh: (name = 'load') => this.execute(name),
      }
      this._store.$resource = controller
      this.controllerInstalled = true
      this.scope.run(() => this.registerTriggers())
    } catch (error) {
      this.dispose()
      if (this.controllerInstalled) delete this._store.$resource
      this.collection?.rollback()
      throw error
    }
  }

  private configureMappings(): void {
    const defaults = this.collection ? { load: this.collection.createMapping() } : {}
    const merged = { ...defaults, ...this.config.mappings }
    this.validateMappings(merged)
    this.registerMappings(merged)
    this.validateRefreshMappings()
  }

  private validateMappings(mappings: Record<string, ResourceMapping | false | undefined>): void {
    for (const [name, mapping] of Object.entries(mappings)) {
      assertResourceKey(name)
      if (mapping === false) continue
      if (!mapping || typeof mapping !== 'object' || !mapping.trigger) {
        throw new TypeError(`Invalid resource mapping '${name}'`)
      }
      assertResourceKey(mapping.method)
      if (typeof Reflect.get(this.repository, mapping.method) !== 'function') {
        throw new TypeError(`Repository method '${mapping.method}' for mapping '${name}' is not a function`)
      }
      if (!['manual', 'watch', 'action'].includes(mapping.trigger.type)) {
        throw new TypeError(`Invalid trigger for mapping '${name}'`)
      }
      if (mapping.trigger.type === 'watch' && typeof mapping.trigger.select !== 'function') {
        throw new TypeError(`Mapping '${name}' requires a watch selector`)
      }
      if (mapping.trigger.type === 'action' && (typeof mapping.trigger.name !== 'string' || !mapping.trigger.name)) {
        throw new TypeError(`Mapping '${name}' requires an action name`)
      }
      if (mapping.trigger.type === 'action' && mapping.trigger.phase
        && !['before', 'after'].includes(mapping.trigger.phase)) {
        throw new TypeError(`Invalid action phase for mapping '${name}'`)
      }
      if ((mapping.args !== undefined && typeof mapping.args !== 'function')
        || (mapping.apply !== undefined && typeof mapping.apply !== 'function')) {
        throw new TypeError(`Invalid callbacks for mapping '${name}'`)
      }
      assertDelay(mapping.debounceMs, 'debounceMs')
      if (mapping.refresh && typeof mapping.refresh.intervalMs !== 'number') {
        throw new TypeError('refresh.intervalMs is required')
      }
      assertDelay(mapping.refresh?.intervalMs, 'refresh.intervalMs', false)
      const concurrency = mapping.concurrency ?? this.config.defaults?.concurrency
      if (concurrency && !['latest', 'parallel', 'skip-while-running'].includes(concurrency)) {
        throw new TypeError(`Invalid concurrency policy for mapping '${name}'`)
      }
    }
    this.validateMappingDefaults()
  }

  private validateMappingDefaults(): void {
    const [subscriberDefaults, storeDefaults] = this.config.defaultsToValidate ?? [undefined, this.config.defaults]
    assertDelay(subscriberDefaults?.debounceMs, 'default debounceMs')
    assertDelay(storeDefaults?.debounceMs, 'store debounceMs')
  }

  private registerMappings(mappings: Record<string, ResourceMapping | false | undefined>): void {
    for (const [name, mapping] of Object.entries(mappings)) {
      if (!mapping) continue
      this.mappings.set(name, mapping)
      this.statuses[name] = { pending: 0, error: null }
      this.running.set(name, { sequence: 0, controllers: new Set() })
    }
  }

  private validateRefreshMappings(): void {
    for (const [name, mapping] of this.mappings) {
      if (mapping.refresh?.mapping && !this.mappings.has(mapping.refresh.mapping)) {
        throw new TypeError(`Unknown refresh mapping '${mapping.refresh.mapping}' for '${name}'`)
      }
    }
  }

  private registerTriggers(): void {
    this.collection?.registerTriggers()
    this.registerActionTriggers()
    this.registerWatchTriggers()
    this.registerRefreshTimers()
  }

  private registerActionTriggers(): void {
    const actions = [...this.mappings].filter(([, mapping]) => mapping.trigger.type === 'action')
    if (!actions.length) return
    this.onAction = ({ name, args, after }) => {
      const actionArgs = Array.isArray(args) ? args : [args]
      for (const [id, mapping] of actions) {
        const trigger = mapping.trigger
        if (trigger.type !== 'action' || trigger.name !== name) continue
        const action: ResourceAction = { name, args: actionArgs }
        if (trigger.phase === 'after') {
          after(result => this.schedule(id, { ...action, result }))
        } else {
          this.schedule(id, action)
        }
      }
    }
  }

  private registerWatchTriggers(): void {
    for (const [id, mapping] of this.mappings) {
      if (mapping.trigger.type !== 'watch') continue
      const trigger = mapping.trigger
      watch(() => trigger.select(this._store), () => this.schedule(id), {
        deep: trigger.deep,
        immediate: !this.server && trigger.immediate === true,
      })
    }
  }

  private registerRefreshTimers(): void {
    if (this.server) return
    for (const [id, mapping] of this.mappings) {
      if (!mapping.refresh) continue
      const target = mapping.refresh.mapping ?? id
      this.timers.push(setInterval(() => this.schedule(target), mapping.refresh.intervalMs))
    }
  }

  private schedule(name: string, action?: ResourceAction): void {
    if (this.disposed) return
    const mapping = this.mappings.get(name)
    const state = this.running.get(name)
    if (!mapping || !state) return
    const delay = mapping.debounceMs ?? this.config.defaults?.debounceMs ?? 0
    const concurrency = mapping.concurrency ?? this.config.defaults?.concurrency ?? 'parallel'
    if (concurrency === 'latest') {
      state.sequence++
      for (const controller of state.controllers) controller.abort()
    }
    if (state.timer) clearTimeout(state.timer)
    const run = () => {
      state.timer = undefined
      void this.execute(name, action).catch(error => this.handleScheduledError(error, name))
    }
    if (delay > 0) state.timer = setTimeout(run, delay)
    else run()
  }

  private handleScheduledError(error: unknown, name: string): void {
    if (this.disposed || (error instanceof DOMException && error.name === 'AbortError')) return
    if (this.config.onError) {
      try {
        this.config.onError(error, { store: this._store, mapping: name })
      } catch (handlerError) {
        console.error(`Resource error handler failed for mapping '${name}'`, handlerError)
      }
    } else {
      console.error(`Resource mapping '${name}' failed in store '${this._store.$id}'`, error)
    }
  }

  private execute(name: string, action?: ResourceAction): Promise<unknown> {
    if (this.disposed) return Promise.reject(new Error('Resource store has been disposed'))
    const mapping = this.mappings.get(name)
    const state = this.running.get(name)
    const status = this.statuses[name]
    if (!mapping || !state || !status) return Promise.reject(new TypeError(`Unknown resource mapping '${name}'`))
    if (state.timer) {
      clearTimeout(state.timer)
      state.timer = undefined
    }
    const concurrency = mapping.concurrency ?? this.config.defaults?.concurrency ?? 'parallel'
    if (concurrency === 'skip-while-running' && state.current) return state.current
    if (concurrency === 'latest') {
      for (const controller of state.controllers) controller.abort()
    }
    const sequence = ++state.sequence
    const abort = new AbortController()
    state.controllers.add(abort)
    status.pending++
    status.error = null
    const context: ResourceContext = { store: this._store, signal: abort.signal, action }
    const promise = (async () => {
      let rejectOnAbort: (() => void) | undefined
      const request = new Promise<unknown>((resolve, reject) => {
        rejectOnAbort = () => reject(new DOMException('Resource request cancelled', 'AbortError'))
        abort.signal.addEventListener('abort', rejectOnAbort, { once: true })
        const method = Reflect.get(this.repository, mapping.method)
        const args = mapping.args?.(context) ?? []
        Promise.resolve(Reflect.apply(method, this.repository, args)).then(resolve, reject)
      })
      try {
        const result = await request
        if (this.disposed || abort.signal.aborted || (concurrency === 'latest' && sequence !== state.sequence)) {
          throw new DOMException('Resource request cancelled', 'AbortError')
        }
        mapping.apply?.(result, context)
        return result
      } catch (error) {
        if (this.disposed || abort.signal.aborted || (concurrency === 'latest' && sequence !== state.sequence)) {
          throw new DOMException('Resource request cancelled', 'AbortError')
        }
        status.error = error
        throw error
      } finally {
        if (rejectOnAbort) abort.signal.removeEventListener('abort', rejectOnAbort)
        state.controllers.delete(abort)
        status.pending--
      }
    })()
    state.current = promise
    void promise.then(() => {
      if (state.current === promise) state.current = undefined
    }, () => {
      if (state.current === promise) state.current = undefined
    })
    return promise
  }

  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.scope.stop()
    for (const timer of this.timers) clearInterval(timer)
    for (const state of this.running.values()) {
      if (state.timer) clearTimeout(state.timer)
      for (const controller of state.controllers) controller.abort()
    }
  }
}
