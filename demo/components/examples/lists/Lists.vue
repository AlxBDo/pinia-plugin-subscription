<script lang="ts" setup>
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { RESOURCE_EVENTS } from 'pinia-plugin-repository-store'
import type { ResourceEvent } from 'pinia-plugin-repository-store'
import { useListsStore } from '../../../stores/lists'

import AddList from './demo/AddList.vue'
import DisplayResult from '../displayResult/DisplayResult.vue'
import GetById from './demo/GetById.vue'
import GetItems from './demo/GetItems.vue'
import RemoveList from './demo/RemoveList.vue'


const listTypeLabels = ['wish', 'shopping', 'task']
const listsStore = useListsStore()
const operationError = ref('')
const saving = computed(() => ['create', 'remove', 'clear']
    .some(mapping => !!listsStore.$resource?.status[mapping]?.pending))
const ready = ref(false)
let resolveCreation: ((created: boolean) => void) | undefined
let unsubscribeReset: (() => void) | undefined

function reloadLists() {
    operationError.value = ''
    // A failure is displayed through $resource.status.load.error
    void listsStore.$resource?.refresh().catch(() => { })
}

function resetStore() {
    listsStore.$reset()
}

function addList(name: string, type: string) {
    if (saving.value) return Promise.resolve(false)
    operationError.value = ''
    return new Promise<boolean>(resolve => {
        resolveCreation = resolve
        listsStore.createList(name, type)
    })
}

function removeList(id: number) {
    if (saving.value) return
    operationError.value = ''
    listsStore.removeList(id)
}

function onRequestEnd(event: ResourceEvent) {
    const { mapping } = event.payload
    if (mapping === 'load') return
    if (mapping === 'create') resolveCreation?.(event.name === RESOURCE_EVENTS.SUCCESS)
    if (event.name === RESOURCE_EVENTS.ERROR) {
        const { error } = event
        operationError.value = error instanceof Error ? error.message : String(error)
        console.error('Lists operation failed:', error)
    }
}

if (!listsStore.$resource) throw new Error('Resource is not available for the lists store')
listsStore.$resource.onEvent(onRequestEnd)

onMounted(() => {
    if (!listsStore.$onResetStore) throw new Error('Reset subscription is not available for the lists store')
    unsubscribeReset = listsStore.$onResetStore(() => {
        if (saving.value) {
            if (!listsStore.$resource?.status.clear?.pending) {
                operationError.value = 'Store reset, but server lists were not deleted because another operation is in progress'
            }
            return
        }
        operationError.value = ''
        listsStore.clearLists()
    })
    ready.value = true
})

onUnmounted(() => {
    unsubscribeReset?.()
})
</script>

<template>
    <section class="lists">
        <h2>Lists store</h2>

        <p>
            This Pinia store combines <code>pinia-plugin-extending-store</code> and
            <code>pinia-plugin-repository-store</code>. It inherits collection state and methods from
            <code>useCollectionStore</code>, while resource mappings load and update data through a
            server-side in-memory API.
        </p>

        <article class="panel panel--option lists__current">
            <header>
                <span class="badge badge--option">Collection</span>
                <h3>Lists in the store</h3>
            </header>
            <DisplayResult :result="listsStore.lists" />
            <p v-if="listsStore.$resource?.status.load?.pending">Loading lists...</p>
            <p v-if="listsStore.$resource?.status.load?.error" role="alert">Could not load lists:
                {{ listsStore.$resource.status.load.error }}</p>
            <p v-if="operationError" role="alert">{{ operationError }}</p>
            <div class="lists__actions">
                <button :disabled="saving" @click="reloadLists">Reload from server</button>
                <button :disabled="saving || !ready" @click="resetStore">Reset store and delete all server
                    lists</button>
            </div>
            <p class="lists__hint">Reset deletes the lists shared by all clients of this demo server.</p>
        </article>

        <div class="lists__forms">
            <article class="panel panel--method">
                <AddList :list-type-labels :add-list="addList" :disabled="saving" />
            </article>
            <article v-if="listsStore.lists.length" class="panel panel--method">
                <RemoveList :lists="listsStore.lists" :remove-list="removeList" :disabled="saving" />
            </article>
            <article class="panel panel--option">
                <GetById :get-item="listsStore.getItem" />
            </article>
            <article class="panel panel--option">
                <GetItems :lists-store />
            </article>
        </div>
    </section>
</template>

<style scoped>
.lists__forms {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 260px), 1fr));
    gap: 1rem;
    margin-top: 1rem;
}

.panel {
    min-width: 0;
    padding: 1rem;
    border: 1px solid;
    border-radius: 12px;
}

.panel--option {
    border-color: #2fb67c;
    background: color-mix(in srgb, #2fb67c 8%, transparent);
}

.panel--method {
    border-color: #646cff;
    background: color-mix(in srgb, #646cff 8%, transparent);
}

.panel header {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.4rem;
}

.panel h3,
.panel :deep(h3) {
    margin: 0;
}

.badge {
    display: inline-block;
    padding: 0.15rem 0.6rem;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 700;
    letter-spacing: 0.04em;
    color: #fff;
}

.badge--option {
    background: #2fb67c;
}

.lists__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
}

.lists__hint {
    margin: 0.75rem 0 0;
    font-size: 0.8rem;
    opacity: 0.8;
}

.lists__forms :deep(form) {
    display: grid;
    align-content: start;
    gap: 0.75rem;
}

.lists__forms :deep(label) {
    display: block;
    margin-bottom: 0.25rem;
    font-size: 0.85rem;
}

.lists__forms :deep(input),
.lists__forms :deep(select) {
    box-sizing: border-box;
    width: 100%;
    padding: 0.5rem;
    border: 1px solid color-mix(in srgb, currentColor 35%, transparent);
    border-radius: 8px;
    font: inherit;
}

.lists__forms :deep(.code > div) {
    max-width: 100%;
}

.lists :deep(button:disabled) {
    cursor: not-allowed;
    opacity: 0.55;
}
</style>