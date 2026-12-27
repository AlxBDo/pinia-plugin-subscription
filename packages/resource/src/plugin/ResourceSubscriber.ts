import { StoreSubscriber } from 'pinia-plugin-subscription/helpers'
import type { PiniaPluginContext } from 'pinia'
import type {} from 'pinia-plugin-subscription'
import type { PluginOptions } from 'pinia-plugin-subscription/types'
import type { ResourceController, ResourceStoreOptions, ResourceSubscriberOptions } from '../types'
import type { ResolvedResourceStoreOptions } from '../types/internal'
import { ResourceStore } from '../store/ResourceStore'

class ResourceSubscriber extends StoreSubscriber<ResourceStore> {
  protected _name = 'pinia-plugin-resource'

  constructor(private readonly resourceOptions: ResourceSubscriberOptions) {
    super(ResourceStore)
    this.execution = { order: -1, ...resourceOptions.execution }
    this.hydrationScheduler = resourceOptions.hydrationScheduler
  }

  override invoke(context: PiniaPluginContext, options?: PluginOptions): boolean {
    const storeOptions = context.options.storeOptions
    const resource = storeOptions?.resource
    if (!resource || typeof resource !== 'object' || Array.isArray(resource)) {
      return super.invoke(context, options)
    }

    const resolved: ResolvedResourceStoreOptions = {
      ...resource,
      defaults: {
        debounceMs: resource.defaults?.debounceMs ?? this.resourceOptions.defaults?.debounceMs,
        concurrency: resource.defaults?.concurrency ?? this.resourceOptions.defaults?.concurrency,
      },
      mappings: { ...this.resourceOptions.mappings, ...resource.mappings },
      environment: this.resourceOptions.environment,
      onError: this.resourceOptions.onError,
      defaultsToValidate: [this.resourceOptions.defaults, resource.defaults],
    }
    return super.invoke({
      ...context,
      options: { ...context.options, storeOptions: { ...storeOptions, resource: resolved } },
    }, options)
  }
}

export function createResourceSubscriber(options: ResourceSubscriberOptions = {}) {
  return new ResourceSubscriber(options)
}

declare module 'pinia-plugin-subscription/types' {
  interface StoreOptionsExtensions {
    resource?: ResourceStoreOptions
  }
}

declare module 'pinia' {
  interface PiniaCustomProperties {
    $resource?: ResourceController
  }
}
