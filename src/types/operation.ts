/** Identifies an observed operation independently of its presentation. */
export interface Operation {
    kind: 'plugin' | 'subscriber:deferred' | 'store:mutation' | 'store:action' | 'store:action:after' | 'store:action:onError'
    sequence?: number
    action?: string
    subscriber?: string
}
