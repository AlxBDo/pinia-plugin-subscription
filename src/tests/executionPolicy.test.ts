import { describe, expect, it, vi } from 'vitest'
import ExecutionPolicy from '../orchestration/ExecutionPolicy'

import type { StoreSubscriberInterface } from '../types/store-subscriber'

const subscriber = (props: Partial<StoreSubscriberInterface> = {}) => ({ name: 'sub', ...props }) as StoreSubscriberInterface

describe('ExecutionPolicy', () => {
    it('merges execution options: defaults < subscriber < per-subscriber override', () => {
        const policy = new ExecutionPolicy({
            subscriberExecution: { sub: { order: 3 } }
        })

        expect(policy.resolveExecution(subscriber({ execution: { hydration: 'defer', order: 2 } })))
            .toEqual({ environment: 'both', hydration: 'defer', order: 3 })
    })

    it('filters by runtime environment', () => {
        const policy = new ExecutionPolicy({ runtimeEnvironment: 'server' })

        expect(policy.shouldInvoke({ environment: 'both', hydration: 'immediate', order: 9 })).toBe(true)
        expect(policy.shouldInvoke({ environment: 'server', hydration: 'immediate', order: 9 })).toBe(true)
        expect(policy.shouldInvoke({ environment: 'client', hydration: 'immediate', order: 9 })).toBe(false)
    })

    it('defers hydration only on the client', () => {
        const deferred = { environment: 'both', hydration: 'defer', order: 9 } as const

        expect(new ExecutionPolicy({ runtimeEnvironment: 'client' }).shouldScheduleAfterHydration(deferred)).toBe(true)
        expect(new ExecutionPolicy({ runtimeEnvironment: 'server' }).shouldScheduleAfterHydration(deferred)).toBe(false)
    })

    it('uses the subscriber scheduler when provided', () => {
        const own = vi.fn()
        const policy = new ExecutionPolicy()

        expect(policy.resolveHydrationScheduler(subscriber())).not.toBe(own)
        expect(policy.resolveHydrationScheduler(subscriber({ hydrationScheduler: own }))).toBe(own)
    })
})
