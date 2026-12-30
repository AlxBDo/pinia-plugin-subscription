<script setup lang="ts">
import CodeExplanation from '../../../shared/CodeExplanation.vue'
</script>

<template>
    <h3>Lists Store creation</h3>
    <CodeExplanation>
        <template #explanation>
            <small>
                The lists store extends the collection store. Resource mappings load the server data into its
                existing collection and call the repository when a store action adds or removes lists.
            </small>
        </template>

        <template #code>
            <pre>
                {{`
resource: {
    repository: listsRepository,
    mappings: {
        load: {
            trigger: { type: 'watch', select: () => true, immediate: true },
            method: 'findAll',
            args: ({ signal }) => [{ signal }],
            apply: (result, { store }) => store.setItems(result),
            concurrency: 'latest'
        },
        create: {
            trigger: { type: 'action', name: 'createList' },
            method: 'create',
            args: ({ action }) => action.args,
            apply: (result, { store }) => store.$resource.refresh('load')
        }
    }
}`}}
            </pre>
        </template>
    </CodeExplanation>
</template>