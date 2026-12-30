import { EnhancedStore, getStoreInstanceId } from 'pinia-plugin-subscription/helpers'
import { effectScope, getCurrentScope, onScopeDispose, watch } from 'vue'
import type { EffectScope } from 'vue'
import type { StoreEvent } from 'pinia-plugin-subscription/types'
import type {
  ResourceAction,
  ResourceController,
  ResourceEvent,
  ResourceEventCallback,
  ResourceMapping,
} from '../types'
import type { ResolvedResourceStoreOptions } from '../types/internal'
import { ResourceCollection } from '../collection/ResourceCollection'
import { RESOURCE_EVENTS } from '../events'
import { ResourceRequestExecutor } from '../execution/ResourceRequestExecutor'
import { ResourceScheduler } from '../scheduler/ResourceScheduler'
import { assertResourceKey } from '../validation'

function assertDelay(value: number | undefined, name: string, allowZero = true): void {
  if (value !== undefined && (!Number.isFinite(value) || value < 0 || value > 2_147_483_647 || (!allowZero && value === 0))) {
    throw new TypeError(`${name} must be ${allowZero ? 'a non-negative' : 'a positive'} finite timer delay`)
  }
}

function isResourceEvent(event: StoreEvent): event is StoreEvent & ResourceEvent {
  const payload = event.payload
  return (event.name === RESOURCE_EVENTS.SUCCESS || event.name === RESOURCE_EVENTS.ERROR || event.name === RESOURCE_EVENTS.CANCELLED)
    && !!payload && typeof payload === 'object' && !Array.isArray(payload)
    && typeof payload.mapping === 'string' && typeof payload.operationId === 'number'
    && (payload.action === undefined || typeof payload.action === 'string')
}

export class ResourceStore extends EnhancedStore {
  protected override _name = 'ResourceStore'
  protected static override _requiredKeys = ['resource']
  private readonly scope: EffectScope = effectScope(true)
  private readonly mappings = new Map<string, ResourceMapping>()
  private readonly periodicTargets = new Set<string>()
  private readonly eventSubscriptions = new Set<() => void>()
  private collection?: ResourceCollection
  private repository!: object
  private scheduler!: ResourceScheduler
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
    this.onDispose(() => this.dispose())
    try {
      this.repository = typeof this.config.repository === 'function'
        ? this.config.repository(this._store)
        : this.config.repository

      if (!this.repository || typeof this.repository !== 'object') {
        throw new TypeError('A resource repository must be an object')
      }
      if ('$resource' in this._store) {
        throw new TypeError('Store already defines $resource')
      }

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
      const getConfig = () => this.config
      const executor = new ResourceRequestExecutor(
        this._store, this.repository, this.mappings, this.periodicTargets, getConfig,
        (event, payload, error) => { this.emit(this._store, event, { ...payload }, { error }) },
      )
      this.scheduler = new ResourceScheduler(this._store, this.mappings, executor, getConfig)
      const controller: ResourceController = {
        status: executor.statuses,
        refresh: (name = 'load') => this.scheduler.refresh(name),
        onEvent: callback => this.subscribeToEvents(callback),
      }
      this._store.$resource = controller
      this.controllerInstalled = true
      this.scope.run(() => this.registerTriggers())
    } catch (error) {
      this.dispose()
      if (this.controllerInstalled) {
        delete this._store.$resource
      }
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
    }
  }

  private validateRefreshMappings(): void {
    for (const [name, mapping] of this.mappings) {
      if (!mapping.refresh) continue

      const target = mapping.refresh.mapping ?? name
      if (!this.mappings.has(target)) {
        throw new TypeError(`Unknown refresh mapping '${target}' for '${name}'`)
      }
      this.periodicTargets.add(target)
    }
  }

  private registerTriggers(): void {
    this.collection?.registerTriggers()
    this.registerActionTriggers()
    this.registerWatchTriggers()
    this.scheduler.registerRefreshTimers(this.server)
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
          after(result => this.scheduler.schedule(id, { ...action, result }))
        } else {
          this.scheduler.schedule(id, action)
        }
      }
    }
  }

  private registerWatchTriggers(): void {
    for (const [id, mapping] of this.mappings) {
      if (mapping.trigger.type !== 'watch') continue

      const trigger = mapping.trigger
      watch(() => trigger.select(this._store), () => this.scheduler.schedule(id), {
        deep: trigger.deep,
        immediate: !this.server && trigger.immediate === true,
      })
    }
  }

  private subscribeToEvents(callback: ResourceEventCallback): () => void {
    const subscriber = this.createEventSubscriber(callback)
    return this.trackEventSubscription(() => subscriber.unsubscribe())
  }

  private createEventSubscriber(callback: ResourceEventCallback) {
    if (this.disposed) throw new Error('Resource store has been disposed')
    if (typeof callback !== 'function') throw new TypeError('Resource event callback must be a function')
    if (!this._eventsRegistry) throw new Error('Resource events registry is not available')

    const subscriber = this._eventsRegistry.createSubscriber('resource-events')
    const options = { instanceId: getStoreInstanceId(this._store), source: this.name }
    const consume = (event: StoreEvent) => {
      if (!isResourceEvent(event)) throw new TypeError(`Invalid resource event '${event.name}'`)
      return callback(event)
    }
    Object.values(RESOURCE_EVENTS).forEach(name => subscriber.addSubscription(name, consume, options))
    return subscriber
  }

  private trackEventSubscription(dispose: () => void): () => void {
    const unsubscribe = () => {
      dispose()
      this.eventSubscriptions.delete(unsubscribe)
    }
    this.eventSubscriptions.add(unsubscribe)
    if (getCurrentScope()) onScopeDispose(unsubscribe)
    return unsubscribe
  }

  private dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.eventSubscriptions.forEach(unsubscribe => unsubscribe())
    this.scope.stop()
    this.scheduler?.dispose()
  }
}
