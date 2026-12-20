import Event from "./event"
import type { StoreEventConstructorOptions } from "../types/events"

export default class StoreEvent extends Event {
    public instanceId?: string

    constructor(name: string, { payload, payloadFormat, error, scope, source, instanceId }: StoreEventConstructorOptions = {}) {
        super(name, { payload, payloadFormat, error, scope, source })
        this.instanceId = instanceId
    }
}