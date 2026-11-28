import { StoreSubscriber } from 'pinia-plugin-subscription/helpers'
import DemoStore from '../core/DemoStore'


class DemoStoreSubscriber extends StoreSubscriber<DemoStore> {
    protected _name: string = 'DemoStoreSubscriber'

    constructor() {
        super(
            DemoStore.customizeStore.bind(DemoStore)
        )
    }
}

export function createDemoPluginClass(): DemoStoreSubscriber {
    return new DemoStoreSubscriber()
}