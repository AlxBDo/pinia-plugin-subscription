import type { ResourceEventPayload, ResourceMappingDefaults, ResourceStoreOptions, ResourceSubscriberOptions } from './index'

export type ResourceEventPublisher = (event: string, payload: ResourceEventPayload, error?: unknown) => void

export interface ResolvedResourceStoreOptions extends ResourceStoreOptions {
  environment?: ResourceSubscriberOptions['environment']
  onError?: ResourceSubscriberOptions['onError']
  defaultsToValidate?: [ResourceMappingDefaults | undefined, ResourceMappingDefaults | undefined]
}
