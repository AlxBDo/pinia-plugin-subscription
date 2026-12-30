import type { List } from '../models/liste'

const endpoint = '/api/demo/lists'

async function request(path: string, options?: RequestInit): Promise<unknown> {
    const response = await fetch(path, options)
    if (!response.ok) {
        const body: unknown = await response.json()
        const message = body && typeof body === 'object' && 'error' in body && typeof body.error === 'string'
            ? body.error
            : `HTTP ${response.status}`
        throw new Error(message)
    }
    return response.json()
}

export const listsRepository = {
    async findAll({ signal }: { signal: AbortSignal }): Promise<List[]> {
        const result = await request(endpoint, { signal })
        if (!Array.isArray(result)) throw new TypeError('Invalid lists response')
        return result
    },
    async create(name: string, type: string): Promise<void> {
        await request(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name, type })
        })
    },
    async remove(id: number): Promise<void> {
        await request(`${endpoint}/${id}`, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' }
        })
    },
    async clearAll(): Promise<void> {
        await request(endpoint, {
            method: 'DELETE',
            headers: { 'Content-Type': 'application/json' }
        })
    }
}
