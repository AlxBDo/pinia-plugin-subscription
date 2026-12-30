import type { InjectionKey } from 'vue'
import type { EventRegistry } from 'pinia-plugin-subscription/types'

export const eventsRegistryKey: InjectionKey<EventRegistry> = Symbol('events-registry')
