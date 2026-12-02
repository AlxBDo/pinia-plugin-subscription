import Messenger from './Messenger'
import type {
    MessengerProvider as MessengerProviderInterface
} from '../types/messenger'

/**
 * Abstract class providing access to the events messenger.
 * Manages the messenger instance and provides a getter for it.
 */
export default abstract class MessengerProvider implements MessengerProviderInterface {
    get messenger() {
        return this._messenger
    }

    constructor(
        private readonly _messenger: Messenger
    ) { }
}