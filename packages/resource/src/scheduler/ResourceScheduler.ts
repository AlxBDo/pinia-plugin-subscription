import type { StoreGeneric } from 'pinia'
import type { ResourceAction, ResourceMapping } from '../types'
import type { ResolvedResourceStoreOptions } from '../types/internal'
import { ResourceRequestExecutor } from '../execution/ResourceRequestExecutor'

export class ResourceScheduler {
  private readonly debounceTimers = new Map<string, ReturnType<typeof setTimeout>>()
  private readonly intervals: ReturnType<typeof setInterval>[] = []
  private disposed = false

  constructor(
    private readonly store: StoreGeneric,
    private readonly mappings: Map<string, ResourceMapping>,
    private readonly executor: ResourceRequestExecutor,
    private readonly getConfig: () => ResolvedResourceStoreOptions,
  ) {}

  registerRefreshTimers(server: boolean): void {
    if (server) return

    for (const [id, mapping] of this.mappings) {
      if (!mapping.refresh) continue
      const target = mapping.refresh.mapping ?? id
      this.intervals.push(setInterval(() => this.schedule(target), mapping.refresh.intervalMs))
    }
  }

  schedule(name: string, action?: ResourceAction): void {
    if (this.disposed) return

    const mapping = this.mappings.get(name)
    if (!mapping) return

    const delay = mapping.debounceMs ?? this.getConfig().defaults?.debounceMs ?? 0
    this.executor.invalidate(name)
    this.clearDebounce(name)
    const run = () => {
      this.debounceTimers.delete(name)
      void this.executor.execute(name, action).catch(error => this.handleScheduledError(error, name))
    }
    if (delay > 0) this.debounceTimers.set(name, setTimeout(run, delay))
    else run()
  }

  refresh(name: string): Promise<unknown> {
    if (!this.disposed) this.clearDebounce(name)
    return this.executor.execute(name)
  }

  private clearDebounce(name: string): void {
    const timer = this.debounceTimers.get(name)
    if (timer !== undefined) {
      clearTimeout(timer)
      this.debounceTimers.delete(name)
    }
  }

  private handleScheduledError(error: unknown, name: string): void {
    if (this.disposed || (error instanceof DOMException && error.name === 'AbortError')) return

    const config = this.getConfig()
    if (config.onError) {
      try {
        config.onError(error, { store: this.store, mapping: name })
      } catch (handlerError) {
        console.error(`Resource error handler failed for mapping '${name}'`, handlerError)
      }
    } else {
      console.error(`Resource mapping '${name}' failed in store '${this.store.$id}'`, error)
    }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    for (const timer of this.intervals) clearInterval(timer)
    for (const timer of this.debounceTimers.values()) clearTimeout(timer)
    this.debounceTimers.clear()
    this.executor.dispose()
  }
}
