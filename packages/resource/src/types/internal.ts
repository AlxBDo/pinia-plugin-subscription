import type { ResourceMappingDefaults, ResourceStoreOptions, ResourceSubscriberOptions } from './index'

export interface ResolvedResourceStoreOptions extends ResourceStoreOptions {
  environment?: ResourceSubscriberOptions['environment']
  onError?: ResourceSubscriberOptions['onError']
  defaultsToValidate?: [ResourceMappingDefaults | undefined, ResourceMappingDefaults | undefined]
}
