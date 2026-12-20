import type { Event as EventInterface, EventPayload } from '../types/events'

export default class Event implements EventInterface {
    public payload?: EventPayload
    public payloadFormat?: EventInterface['payloadFormat']
    public error?: unknown
    public scope?: string
    public source?: string

    constructor(
        public name: string,
        { payload, payloadFormat, error, scope, source }: Omit<EventInterface, 'name'> = {}
    ) {
        this.payload = payload
        this.payloadFormat = payloadFormat
        this.error = error
        this.scope = scope
        this.source = source
    }
}