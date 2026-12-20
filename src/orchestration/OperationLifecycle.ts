import type { PluginOrchestratorOptions } from "../types/plugin-orchestrator"
import type { EventReporter } from "../types/orchestration-events"
import type { EventDetails } from "../types/events"
import type { Operation } from "../types/operation"
import type { Store } from "pinia"

const defaultDeferredOperationTimeout = 2500

/** Reports operation boundaries and safely runs asynchronous callbacks. */
export default class OperationLifecycle {
    private _options: PluginOrchestratorOptions | undefined
    private _reporter: EventReporter
    private _seq = 0

    constructor(options: PluginOrchestratorOptions | undefined, reporter: EventReporter) {
        this._options = options
        this._reporter = reporter
    }

    /** Returns a sequence number unique per plugin instance. */
    nextSeq(): number {
        return ++this._seq
    }

    start(operation: Operation, store: Store, payload?: EventDetails): void {
        this._reporter.operation('start', store, operation, payload)
    }

    end(operation: Operation, store: Store): void {
        this._reporter.operation('end', store, operation)
    }

    /** Ends an operation once all async callbacks are settled. */
    endAfter(pending: (Promise<void> | undefined)[], end: () => void): void {
        const promises = pending.filter((p): p is Promise<void> => !!p)
        if (promises.length) {
            Promise.all(promises).then(end)
        } else {
            end()
        }
    }

    /**
     * Ends an operation once `pending` settles, or after the configured timeout.
     */
    closeWhenSettled(
        pending: Promise<unknown>,
        closeGroup: () => void,
        store: Store,
        subscriberName: string
    ): void {
        let closed = false
        const closeOnce = () => {
            if (closed) {
                return
            }
            closed = true
            globalThis.clearTimeout(timer)
            closeGroup()
        }
        const timeout = this._options?.deferredOperationTimeout ?? defaultDeferredOperationTimeout
        const timer = globalThis.setTimeout(() => {
            if (closed) {
                return
            }
            this._reporter.reportError(
                store,
                'subscriber:deferred:timeout',
                new Error(`Subscriber "${subscriberName}" hydration still pending after ${timeout}ms`)
            )
            closeOnce()
        }, timeout)

        pending.then(closeOnce, closeOnce)
    }

    /**
     * Runs a callback, reporting sync errors and async rejections.
     * @returns a never-rejecting promise when the callback is asynchronous, undefined otherwise.
     */
    runSafely(
        callback: () => unknown,
        errorLabel: string,
        store: Store,
        extra?: () => Record<string, unknown>
    ): Promise<void> | undefined {
        try {
            const result = callback()
            if (result && typeof (result as Promise<unknown>).then === 'function') {
                return Promise.resolve(result).then(
                    () => undefined,
                    error => this._reporter.reportError(store, errorLabel, error, extra)
                )
            }
        } catch (error) {
            this._reporter.reportError(store, errorLabel, error, extra)
        }
    }
}
