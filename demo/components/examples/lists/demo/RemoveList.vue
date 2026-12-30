<script setup lang="ts">
import { ref, type PropType } from 'vue'
import MethodDemoForm from '../../../shared/form/MethodDemoForm.vue'
import type { List } from '../../../../models/liste.ts'

const props = defineProps({
    lists: { type: Array as PropType<List[]> },
    removeList: { type: Function as PropType<(id: number) => void>, required: true },
    disabled: Boolean
})

const listId = ref<number>()

function getResult() {
    if (!listId.value || props.disabled) { return }

    props.removeList(listId.value)
}
</script>

<template>
    <MethodDemoForm v-if="lists && lists.length" :get-result title="Remove a list" submit-btn="Remove">
        <template #inputs>
            <div>
                <label for="remove-item-select">Lists :</label>
                <select id="remove-item-select" v-model="listId" :disabled="disabled" required>
                    <option v-for="list in lists" :key="`list-rm-opt-${list.id}`" :value="list.id">
                        {{ list.name }}
                    </option>
                </select>
            </div>
        </template>
    </MethodDemoForm>
</template>