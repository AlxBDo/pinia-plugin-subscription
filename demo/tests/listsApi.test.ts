import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { createServer, type ViteDevServer } from 'vite'
import { createListsApi } from '../server/listsApi'

async function listen(server: ViteDevServer): Promise<string> {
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
    return `http://127.0.0.1:${address.port}/api/demo/lists`
}

describe('demo lists API', () => {
    let server: ViteDevServer
    let endpoint: string

    beforeAll(async () => {
        server = await createServer({
            configFile: false,
            plugins: [createListsApi()],
            optimizeDeps: { noDiscovery: true },
            server: { host: '127.0.0.1', hmr: false }
        })
        endpoint = await listen(server)
    })

    afterAll(async () => { await server?.close() })

    it('shares data between requests and assigns unique IDs after deletion', async () => {
        const original = await (await fetch(endpoint)).json()
        expect(original).toHaveLength(3)

        const removed = await fetch(`${endpoint}/2`, {
            method: 'DELETE', headers: { 'Content-Type': 'application/json' }
        })
        expect(removed.status).toBe(200)
        const created = await fetch(endpoint, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: 'Another list', type: '1' })
        })
        expect(created.status).toBe(201)
        expect(await created.json()).toEqual({ id: 4, name: 'Another list', type: '1' })
        expect(await (await fetch(endpoint)).json()).toEqual([
            original[0], original[2], { id: 4, name: 'Another list', type: '1' }
        ])
        expect(await (await fetch(`${endpoint}?type=1&page=1&itemsPerPage=1`)).json()).toEqual([
            { id: 4, name: 'Another list', type: '1' }
        ])
    })

    it('rejects invalid input, cross-origin writes and missing lists', async () => {
        const headers = { 'Content-Type': 'application/json' }
        expect((await fetch(endpoint, { method: 'POST', headers, body: '{"name":""}' })).status).toBe(400)
        expect((await fetch(endpoint, { method: 'POST', headers, body: '{' })).status).toBe(400)
        expect((await fetch(endpoint, {
            method: 'POST', headers, body: JSON.stringify({ name: 'x'.repeat(16_385), type: '0' })
        })).status).toBe(413)
        expect((await fetch(endpoint, {
            method: 'POST', headers: { ...headers, Origin: 'https://other.example' },
            body: JSON.stringify({ name: 'Rejected', type: '0' })
        })).status).toBe(403)
        expect((await fetch(`${endpoint}/999`, { method: 'DELETE', headers })).status).toBe(404)
        expect((await fetch(`${endpoint}?page=0`)).status).toBe(400)
    })

    it('checks origin and content type before clearing shared lists, and keeps IDs unique', async () => {
        const headers = { 'Content-Type': 'application/json' }
        expect((await fetch(endpoint, {
            method: 'DELETE', headers: { ...headers, Origin: 'https://other.example' }
        })).status).toBe(403)
        expect((await (await fetch(endpoint)).json()).length).toBeGreaterThan(0)
        expect((await fetch(endpoint, { method: 'DELETE' })).status).toBe(403)
        expect((await fetch(endpoint, { method: 'DELETE', headers })).status).toBe(200)
        expect(await (await fetch(endpoint)).json()).toEqual([])
        const created = await fetch(endpoint, {
            method: 'POST', headers, body: JSON.stringify({ name: 'New list', type: '0' })
        })
        expect(await created.json()).toEqual({ id: 5, name: 'New list', type: '0' })
    })

    it('starts a new server with a fresh dataset', async () => {
        const freshServer = await createServer({
            configFile: false,
            plugins: [createListsApi()],
            optimizeDeps: { noDiscovery: true },
            server: { host: '127.0.0.1', hmr: false }
        })
        try {
            const response = await fetch(await listen(freshServer))
            expect((await response.json()).map((list: { id: number }) => list.id)).toEqual([1, 2, 3])
        } finally {
            await freshServer.close()
        }
    })
})
