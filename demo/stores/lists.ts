import { defineAStore } from "pinia-plugin-subscription"
import { createParentStore } from "pinia-plugin-extending-store"
import { useCollectionStore } from "pinia-plugin-extending-store/stores"
import { defineResourceMapping } from 'pinia-plugin-repository-store'

import type { StoreGeneric } from 'pinia'
import type { CollectionStoreMethods, SearchCollectionCriteria } from "pinia-plugin-extending-store/types"
import type { List } from "../models/liste"
import { listsRepository } from '../repositories/listsRepository'


export interface ListsStoreMethods extends Omit<CollectionStoreMethods<List>, 'getItems'> {
    getLists: (criteria?: SearchCollectionCriteria) => List[]
    createList: (name: string, type: string) => void
    removeList: (id: number) => void
    clearLists: () => void
}

export interface ListsState { lists: List[] }

type ListsMappingStore = StoreGeneric & ListsStoreMethods & ListsState

const defineListsMapping = defineResourceMapping<ListsMappingStore, typeof listsRepository>()

function reloadLists({ store }: { store: ListsMappingStore }) {
    // A failure remains available in $resource.status.load.error
    void store.$resource?.refresh('load').catch(() => { })
}

const loadLists = defineListsMapping({
    trigger: { type: 'watch', select: () => true, immediate: true },
    method: 'findAll',
    args: ({ signal }) => [{ signal }],
    apply: (result, { store }) => { store.setItems(result) },
    concurrency: 'latest'
})

const createList = defineListsMapping({
    trigger: { type: 'action', name: 'createList' },
    method: 'create',
    args: ({ action }) => [action!.args[0] as string, action!.args[1] as string],
    apply: (_result, context) => reloadLists(context)
})

const removeList = defineListsMapping({
    trigger: { type: 'action', name: 'removeList' },
    method: 'remove',
    args: ({ action }) => [action!.args[0] as number],
    apply: (_result, context) => reloadLists(context)
})

const clearLists = defineListsMapping({
    trigger: { type: 'action', name: 'clearLists' },
    method: 'clearAll',
    args: () => [],
    apply: (_result, context) => reloadLists(context)
})


export const useListsStore = (id?: string) => defineAStore<ListsStoreMethods, ListsState>(
    id ?? 'lists',
    () => ({
        // The resource plugin observes these actions and calls the repository
        createList(_name: string, _type: string) { },
        removeList(_id: number) { },
        clearLists() { }
    }),
    {
        active: true,
        demo: true,
        resource: {
            repository: listsRepository,
            mappings: { load: loadLists, create: createList, remove: removeList, clear: clearLists }
        },
        parentsStores: [
            createParentStore('listsCollection', useCollectionStore, {
                actionsToRename: { getItems: 'getLists' },
                propertiesToRename: { items: 'lists' }
            })
        ]
    }
)()

export type ListsStore = ReturnType<typeof useListsStore>