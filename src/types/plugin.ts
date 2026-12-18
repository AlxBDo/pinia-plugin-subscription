import type { EventRegistry } from "./events"
import type { Tracer } from "./trace"

export interface PluginOptions {
    eventsRegistry?: EventRegistry
    createTracer?: (source: string) => Tracer
}
