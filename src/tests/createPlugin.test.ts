import { beforeEach, describe, expect, it, vi } from 'vitest'
import PluginOrchestrator from '../orchestration/PluginOrchestrator'
import { createPlugin } from '../plugins/createPlugin'

import type { StoreSubscriberInterface } from '../types/plugin'

vi.mock('../orchestration/PluginOrchestrator', () => ({
    default: vi.fn().mockImplementation(function (
        this: {
            plugin?: ReturnType<typeof vi.fn>
            subscribers?: unknown
        },
        subscribers: StoreSubscriberInterface[]
    ) {
        this.subscribers = subscribers
        this.plugin = vi.fn()
    })
}))

describe('createPlugin', () => {
    beforeEach(() => {
        vi.clearAllMocks()
    })

    it('passes subscribers to PluginOrchestrator', () => {
        const subscribers: StoreSubscriberInterface[] = [{ invoke: vi.fn() } as unknown as StoreSubscriberInterface]

        createPlugin(subscribers)

        expect(PluginOrchestrator).toHaveBeenCalledWith(subscribers, undefined)
    })

    it('returns a bound function', () => {
        expect(typeof createPlugin([])).toBe('function')
    })

    it('handles an empty subscribers array', () => {
        createPlugin([])

        expect(PluginOrchestrator).toHaveBeenCalledWith([], undefined)
    })

    it('forwards hydration options', () => {
        const subscribers: StoreSubscriberInterface[] = [{ invoke: vi.fn() } as unknown as StoreSubscriberInterface]
        const options = { runtimeEnvironment: 'client' as const, hydrationScheduler: vi.fn() }

        createPlugin(subscribers, options)

        expect(PluginOrchestrator).toHaveBeenCalledWith(subscribers, {
            execution: undefined,
            hydrationScheduler: options.hydrationScheduler,
            runtimeEnvironment: 'client',
            subscriberExecution: undefined,
        })
    })
})
