import Messenger from "../services/Messenger"

export type SubscriberFactory = (...optionalArgs: unknown[]) => MessengerSubscriber

export type CreateSubscriberFactory = (messenger: Messenger) => SubscriberFactory

export interface MessengerEmitter {
    emit(channel: string, payload: unknown, scope?: string): boolean
}

export interface MessengerProvider {
    messenger: Messenger
}

export interface MessengerRegistry {
    emitter: MessengerEmitter,
    createSubscriber: CreateSubscriberFactory
}

export interface MessengerSubscriber {
    id: string
    receive(payload: unknown): boolean
    clear(): void
    unsubscribe(): void
}