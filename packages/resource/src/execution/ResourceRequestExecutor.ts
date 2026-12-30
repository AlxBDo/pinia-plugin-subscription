import { reactive } from 'vue'
import type { StoreGeneric } from 'pinia'
import type { ResourceAction, ResourceConcurrency, ResourceContext, ResourceEventPayload, ResourceMapping, ResourceStatus } from '../types'
import type { ResolvedResourceStoreOptions, ResourceEventPublisher } from '../types/internal'
import { RESOURCE_EVENTS } from '../events'

interface RunningMapping {
  sequence: number
  controllers: Set<AbortController>
  current?: Promise<unknown>
}

export class ResourceRequestExecutor {
  readonly statuses = reactive<Record<string, ResourceStatus>>(Object.create(null))
  private readonly running = new Map<string, RunningMapping>()
  private disposed = false
  private operations = 0

  constructor(
    private readonly store: StoreGeneric,
    private readonly repository: object,
    private readonly mappings: Map<string, ResourceMapping>,
    private readonly periodicTargets: Set<string>,
    private readonly getConfig: () => ResolvedResourceStoreOptions,
    private readonly publish: ResourceEventPublisher,
  ) {
    for (const name of mappings.keys()) {
      this.statuses[name] = { pending: 0, error: null }
      this.running.set(name, { sequence: 0, controllers: new Set() })
    }
  }

  private getConcurrency(name: string, mapping: ResourceMapping): ResourceConcurrency {
    return mapping.concurrency
      ?? this.getConfig().defaults?.concurrency
      ?? (this.periodicTargets.has(name) ? 'latest' : 'parallel')
  }

  invalidate(name: string): void {
    if (this.disposed) return
    const mapping = this.mappings.get(name)
    const state = this.running.get(name)
    if (!mapping || !state || this.getConcurrency(name, mapping) !== 'latest') return

    state.sequence++
    for (const controller of state.controllers) controller.abort()
  }

  execute(name: string, action?: ResourceAction): Promise<unknown> {
    if (this.disposed) return Promise.reject(new Error('Resource store has been disposed'))

    const mapping = this.mappings.get(name)
    const state = this.running.get(name)
    const status = this.statuses[name]
    if (!mapping || !state || !status) return Promise.reject(new TypeError(`Unknown resource mapping '${name}'`))

    const concurrency = this.getConcurrency(name, mapping)
    if (concurrency === 'skip-while-running' && state.current) return state.current

    if (concurrency === 'latest') {
      for (const controller of state.controllers) controller.abort()
    }

    const sequence = ++state.sequence
    const abort = new AbortController()
    state.controllers.add(abort)
    status.pending++
    status.error = null
    const context: ResourceContext = { store: this.store, signal: abort.signal, action }
    const operation: ResourceEventPayload = {
      mapping: name,
      operationId: ++this.operations,
      ...(action ? { action: action.name } : {}),
    }
    let cancelled = false
    const cancellation = () => {
      cancelled = true
      return new DOMException('Resource request cancelled', 'AbortError')
    }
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
          throw cancellation()
        }

        mapping.apply?.(result, context)
        return result
      } catch (error) {
        if (this.disposed || abort.signal.aborted || (concurrency === 'latest' && sequence !== state.sequence)) {
          throw cancellation()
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
    // Attached last: listeners observe a settled status and a released `skip-while-running` slot.
    void promise.then(
      () => this.publish(RESOURCE_EVENTS.SUCCESS, operation),
      error => cancelled
        ? this.publish(RESOURCE_EVENTS.CANCELLED, operation)
        : this.publish(RESOURCE_EVENTS.ERROR, operation, error),
    )
    return promise
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const state of this.running.values()) {
      for (const controller of state.controllers) controller.abort()
    }
  }
}
