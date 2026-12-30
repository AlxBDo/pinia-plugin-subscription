// @vitest-environment jsdom
import { createApp, nextTick } from 'vue'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Lists from '../components/examples/lists/Lists.vue'
import { createDemoApp } from '../app'
import { listsRepository } from '../repositories/listsRepository'
import { useListsStore } from '../stores/lists'

describe('lists reset in the demo component', () => {
    let unmount: (() => void) | undefined

    afterEach(() => {
        unmount?.()
        unmount = undefined
        vi.restoreAllMocks()
        document.body.innerHTML = ''
    })

    function mount(
        { pinia }: ReturnType<typeof createDemoApp>,
        beforeMount?: () => void,
        onError?: (error: unknown) => void
    ) {
        const element = document.createElement('div')
        document.body.appendChild(element)
        const app = createApp(Lists)
        app.use(pinia)
        if (onError) app.config.errorHandler = onError
        beforeMount?.()
        app.mount(element)
        unmount = () => { app.unmount(); element.remove() }
        return element
    }

    function resetButton(element: HTMLElement) {
        const button = [...element.querySelectorAll('button')]
            .find(item => item.textContent?.includes('Reset store and delete'))
        if (!button) throw new Error('Reset button not found')
        return button
    }

    it('clears the server on reset and does not reload old lists after a new addition', async () => {
        let lists = [{ id: 1, name: 'Old list', type: '0' }]
        vi.spyOn(listsRepository, 'findAll').mockImplementation(async () => [...lists])
        const clear = vi.spyOn(listsRepository, 'clearAll').mockImplementation(async () => { lists = [] })
        vi.spyOn(listsRepository, 'create').mockImplementation(async (name, type) => {
            lists.push({ id: 2, name, type })
        })
        const demo = createDemoApp('client')
        const element = mount(demo)
        const store = useListsStore()
        await vi.waitFor(() => expect(store.lists).toHaveLength(1))

        resetButton(element).click()
        await vi.waitFor(() => expect(clear).toHaveBeenCalledOnce())
        await vi.waitFor(() => expect(resetButton(element).disabled).toBe(false))
        expect(store.lists).toEqual([])

        const name = element.querySelector<HTMLInputElement>('#name')!
        name.value = 'New list'
        name.dispatchEvent(new Event('input', { bubbles: true }))
        name.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
        await vi.waitFor(() => expect(store.lists).toEqual([{ id: 2, name: 'New list', type: '0' }]))
    })

    it('unsubscribes on unmount and displays asynchronous deletion failures', async () => {
        vi.spyOn(listsRepository, 'findAll').mockResolvedValue([{ id: 1, name: 'Old list', type: '0' }])
        const clear = vi.spyOn(listsRepository, 'clearAll').mockRejectedValue(new Error('Server unavailable'))
        const log = vi.spyOn(console, 'error').mockImplementation(() => { })
        const demo = createDemoApp('client')
        const first = mount(demo)
        unmount!()
        const second = mount(demo)
        await nextTick()

        resetButton(second).click()
        await vi.waitFor(() => expect(second.textContent).toContain('Server unavailable'))
        expect(clear).toHaveBeenCalledOnce()
        expect(resetButton(second).disabled).toBe(false)
        expect(log).toHaveBeenCalledWith('Lists operation failed:', expect.objectContaining({ message: 'Server unavailable' }))
    })

    it('keeps operations disabled across a remount until deletion finishes', async () => {
        vi.spyOn(listsRepository, 'findAll').mockResolvedValue([])
        let finish!: () => void
        const clear = vi.spyOn(listsRepository, 'clearAll').mockImplementation(() =>
            new Promise<void>(resolve => { finish = resolve }))
        const demo = createDemoApp('client')
        const first = mount(demo)
        await nextTick()
        resetButton(first).click()
        expect(clear).toHaveBeenCalledOnce()

        unmount!()
        const second = mount(demo)
        expect(resetButton(second).disabled).toBe(true)
        expect(second.querySelector<HTMLInputElement>('#name')!.disabled).toBe(true)
        finish()
        await vi.waitFor(() => expect(resetButton(second).disabled).toBe(false))
        expect(clear).toHaveBeenCalledOnce()
    })

    it('reports a missing reset subscription', () => {
        vi.spyOn(listsRepository, 'findAll').mockResolvedValue([])
        const demo = createDemoApp('client')
        const onError = vi.fn()
        mount(demo, () => { delete useListsStore().$onResetStore }, onError)
        expect(onError).toHaveBeenCalledWith(
            expect.objectContaining({ message: 'Reset subscription is not available for the lists store' }),
            expect.anything(),
            expect.anything()
        )
    })
})
