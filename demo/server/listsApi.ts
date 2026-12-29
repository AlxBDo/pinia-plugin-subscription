import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'

interface StoredList {
    id: number
    name: string
    type: string
}

const initialLists: StoredList[] = [
    { id: 1, name: 'My first list', type: '0' },
    { id: 2, name: 'My second list', type: '1' },
    { id: 3, name: 'My third list', type: '2' }
]

export function createListsApi(): Plugin {
    const lists = initialLists.map(list => ({ ...list }))
    let nextId = 4

    const middleware = async (request: IncomingMessage, response: ServerResponse, next: () => void) => {
        const url = new URL(request.url ?? '/', 'http://localhost')
        if (url.pathname !== '/api/demo/lists' && !url.pathname.startsWith('/api/demo/lists/')) {
            next()
            return
        }

        const send = (status: number, body: unknown) => {
            response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
            response.end(JSON.stringify(body))
        }

        if (request.method === 'GET' && url.pathname === '/api/demo/lists') {
            const type = url.searchParams.get('type')
            const filtered = type ? lists.filter(list => list.type === type) : lists
            if (!url.searchParams.has('page') && !url.searchParams.has('itemsPerPage')) {
                send(200, filtered)
                return
            }
            const page = Number(url.searchParams.get('page') ?? 1)
            const itemsPerPage = Number(url.searchParams.get('itemsPerPage') ?? 10)
            if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(itemsPerPage) || itemsPerPage < 1 || itemsPerPage > 100) {
                send(400, { error: 'Invalid pagination' })
                return
            }
            send(200, filtered.slice((page - 1) * itemsPerPage, page * itemsPerPage))
            return
        }

        if (request.method !== 'POST' && request.method !== 'DELETE') {
            send(405, { error: 'Method not allowed' })
            return
        }
        const origin = request.headers.origin
        if ((origin && origin !== `http://${request.headers.host}` && origin !== `https://${request.headers.host}`)
            || request.headers['content-type']?.split(';')[0]?.trim() !== 'application/json') {
            send(403, { error: 'Invalid request origin or content type' })
            return
        }

        if (request.method === 'DELETE') {
            if (url.pathname === '/api/demo/lists') {
                lists.splice(0, lists.length)
                send(200, { deleted: true })
                return
            }
            const match = /^\/api\/demo\/lists\/([1-9]\d*)$/.exec(url.pathname)
            const index = match ? lists.findIndex(list => list.id === Number(match[1])) : -1
            if (index < 0) {
                send(404, { error: 'List not found' })
                return
            }
            lists.splice(index, 1)
            send(200, { deleted: true })
            return
        }
        if (url.pathname !== '/api/demo/lists') {
            send(404, { error: 'Not found' })
            return
        }

        let body = ''
        try {
            for await (const chunk of request) {
                body += chunk.toString()
                if (body.length > 16_384) {
                    send(413, { error: 'Request too large' })
                    return
                }
            }
            const input: unknown = JSON.parse(body)
            if (!input || typeof input !== 'object' || !('name' in input) || !('type' in input)
                || typeof input.name !== 'string' || !input.name.trim() || input.name.length > 200
                || typeof input.type !== 'string' || !['0', '1', '2'].includes(input.type)) {
                send(400, { error: 'Invalid list' })
                return
            }
            const list = { id: nextId++, name: input.name.trim(), type: input.type }
            lists.push(list)
            send(201, list)
        } catch (error) {
            if (error instanceof SyntaxError) {
                send(400, { error: 'Invalid JSON' })
                return
            }
            console.error('Demo lists API failed:', error)
            if (!response.headersSent) send(500, { error: 'Lists API failed' })
        }
    }

    return {
        name: 'demo-lists-api',
        configureServer(server) {
            server.middlewares.use((request, response, next) => { void middleware(request, response, next).catch(next) })
        },
        configurePreviewServer(server) {
            server.middlewares.use((request, response, next) => { void middleware(request, response, next).catch(next) })
        }
    }
}
