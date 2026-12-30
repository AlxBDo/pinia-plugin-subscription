import type { MethodKeys, TypedResourceMapping } from './types'

export function defineResourceMapping<Store, Repository>() {
  return <Key extends MethodKeys<Repository>>(mapping: TypedResourceMapping<Store, Repository, Key>) => mapping
}
