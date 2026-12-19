import type { Event } from 'pinia-plugin-subscription/types'

export interface TraceEventContext {
    event: Event
    instanceId?: string
    payload: Record<string, unknown>
    scope?: string
    source: string
}
