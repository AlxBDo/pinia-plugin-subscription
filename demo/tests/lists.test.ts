import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { useCollectionStore } from 'pinia-plugin-extending-store/stores'
import { createListsApi } from '../server/listsApi'
import { createDemoApp } from '../app'
import { useListsStore } from '../stores/lists'
import { listsRepository } from '../repositories/listsRepository'

describe('experimental lists resource', () => {
    let server: ViteDevServer
    let origin: string
    const nativeFetch = globalThis.fetch

    beforeAll(async () => {
        server = await createServer({
            configFile: false,
            plugins: [createListsApi()],
            optimizeDeps: { noDiscovery: true },
            server: { host: '127.0.0.1', hmr: false }
        })
        const http = server.httpServer
        if (!http) throw new Error('Demo API has no HTTP server')
        await new Promise<void>((resolve, reject) => {
            http.once('error', reject)
            http.listen(0, '127.0.0.1', () => {
                http.off('error', reject)
                resolve()
            })
        })
        const address = http.address()
        if (!address || typeof address === 'string') throw new Error('Demo API did not start')
        origin = `http://127.0.0.1:${address.port}`
        vi.stubGlobal('fetch', (input: string, init?: RequestInit) => nativeFetch(`${origin}${input}`, init))
    })

    afterAll(async () => {
        vi.unstubAllGlobals()
        await server?.close()
    })

    it('loads the shared collection and refreshes after server changes', async () => {
        createDemoApp('client')
        const store = useListsStore()
        expect(store.$resource).toBeDefined()
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))
        expect(store.getLists({ type: '1' })).toHaveLength(1)

        await listsRepository.create('Shared list', '0')
        await store.$resource!.refresh()
        expect(store.getLists({ name: 'Shared list' })).toHaveLength(1)
        const created = store.getLists({ name: 'Shared list' })[0]!
        await listsRepository.remove(created.id!)
        await store.$resource!.refresh()
        expect(store.getLists({ name: 'Shared list' })).toHaveLength(0)
        store.$dispose()
    })

    it('keeps the collection empty after a reset until an explicit refresh', async () => {
        createDemoApp('client')
        const store = useListsStore()
        const parent = useCollectionStore('listsCollectionlists')
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))
        const fetchSpy = vi.spyOn(globalThis, 'fetch')

        store.$reset()
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(store.lists).toEqual([])
        expect(parent.items).toEqual([])
        expect(fetchSpy).not.toHaveBeenCalled()

        fetchSpy.mockRestore()
        await store.$resource!.refresh()
        expect(store.lists).toHaveLength(3)
        store.$dispose()
    })

    it('writes through store actions and reloads the collection', async () => {
        createDemoApp('client')
        const store = useListsStore()
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))

        store.createList('From action', '2')
        await vi.waitFor(() => expect(store.getLists({ name: 'From action' })).toHaveLength(1))
        store.removeList(store.getLists({ name: 'From action' })[0]!.id!)
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))
        store.$dispose()
    })

    it('does not fetch on the server', async () => {
        const fetchSpy = vi.spyOn(globalThis, 'fetch')
        createDemoApp('server')
        const store = useListsStore()
        await new Promise(resolve => setTimeout(resolve, 0))
        expect(fetchSpy).not.toHaveBeenCalled()
        store.$dispose()
        fetchSpy.mockRestore()
    })

    it('loads the lists into both the hydrated store and its parent collection', async () => {
        const { pinia: serverPinia } = createDemoApp('server')
        const serverStore = useListsStore()
        serverStore.setItems([{ id: 10, name: 'Server list', type: '0' }])
        const state = JSON.parse(JSON.stringify(serverPinia.state.value))
        serverStore.$dispose()

        createDemoApp('client', state)
        const store = useListsStore()
        const parent = useCollectionStore('listsCollectionlists')
        expect(store.lists).toEqual([{ id: 10, name: 'Server list', type: '0' }])
        store.setItems([{ id: 11, name: 'Parent update', type: '0' }])
        expect(store.lists).toEqual([{ id: 11, name: 'Parent update', type: '0' }])
        store.lists = [{ id: 12, name: 'Child update', type: '1' }]
        expect(parent.items).toEqual([{ id: 12, name: 'Child update', type: '1' }])
        expect(store.getLists()).toEqual(store.lists)
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))
        expect(store.getLists({ type: '1' })).toHaveLength(1)
        await listsRepository.create('Hydrated list', '2')
        await store.$resource!.refresh()
        expect(store.lists).toHaveLength(4)
        expect(store.getLists({ name: 'Hydrated list' })).toHaveLength(1)
        await listsRepository.remove(store.getLists({ name: 'Hydrated list' })[0]!.id!)
        store.$dispose()
    })

    it('clears the server on reset before adding and reloading a new list', async () => {
        createDemoApp('client')
        const store = useListsStore()
        await vi.waitFor(() => expect(store.lists).toHaveLength(3))
        let deletion: Promise<void> | undefined
        const unsubscribe = store.$onResetStore!(() => { deletion = listsRepository.clearAll() })

        store.$reset()
        expect(deletion).toBeDefined()
        await deletion
        await listsRepository.create('Only new list', '0')
        await store.$resource!.refresh()
        expect(store.lists.map(list => list.name)).toEqual(['Only new list'])
        unsubscribe()
        store.$dispose()
    })
})
