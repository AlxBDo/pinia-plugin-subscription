import { EnhancedStoreSubscriber } from 'pinia-plugin-subscription/helpers'
import DemoStore from '../core/DemoStore'


export function createDemoPluginClass(): EnhancedStoreSubscriber<DemoStore> {
    return new EnhancedStoreSubscriber<DemoStore>(
        'DemoStoreSubscriber',
        DemoStore
    )
}