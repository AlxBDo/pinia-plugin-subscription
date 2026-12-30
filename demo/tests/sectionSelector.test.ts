// @vitest-environment jsdom
import { createApp, h, nextTick, ref } from 'vue'
import { afterEach, describe, expect, it } from 'vitest'
import SectionSelector from '../components/shared/SectionSelector.vue'

describe('demo section selector', () => {
    let unmount: (() => void) | undefined

    afterEach(() => {
        unmount?.()
        unmount = undefined
    })

    it('selects an example and exposes the active section through button state', async () => {
        const element = document.createElement('div')
        document.body.appendChild(element)
        const app = createApp({
            setup() {
                const activeSection = ref('lists')
                return () => h(SectionSelector, {
                    activeSection: activeSection.value,
                    sections: ['example', 'lists'],
                    onSetActiveSection: (section: string) => { activeSection.value = section }
                })
            }
        })
        app.mount(element)
        unmount = () => { app.unmount(); element.remove() }

        const example = element.querySelector<HTMLButtonElement>('#show-example')!
        const lists = element.querySelector<HTMLButtonElement>('#show-lists')!
        expect(example.type).toBe('button')
        expect(example.getAttribute('aria-pressed')).toBe('false')
        expect(lists.getAttribute('aria-pressed')).toBe('true')

        example.click()
        await nextTick()
        expect(example.getAttribute('aria-pressed')).toBe('true')
        expect(lists.getAttribute('aria-pressed')).toBe('false')
    })
})
