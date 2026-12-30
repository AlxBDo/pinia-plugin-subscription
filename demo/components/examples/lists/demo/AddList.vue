<script setup lang="ts">
import { ref, type PropType } from 'vue'
import MethodDemoForm from '../../../shared/form/MethodDemoForm.vue'

const props = defineProps({
    listTypeLabels: {
        type: Array as PropType<string[]>,
        required: true
    },
    addList: {
        type: Function as PropType<(name: string, type: string) => Promise<boolean>>,
        required: true
    },
    disabled: Boolean
})

const newListName = ref('')
const newListType = ref('0')

async function addNewList() {
    if (props.disabled) return
    if (await props.addList(newListName.value, String(newListType.value))) initForm()
}

function initForm() {
    newListName.value = ''
    newListType.value = '0'
}
</script>

<template>
    <MethodDemoForm :get-result="addNewList" title="Add a list" submit-btn="Add">
        <template #inputs>
            <div>
                <label for="name">List name:</label>
                <input id="name" v-model="newListName" type="text" maxlength="200" :disabled="disabled" required>
            </div>
            <div>
                <label for="type">List type:</label>
                <select id="type" v-model="newListType" :disabled="disabled" required>
                    <option v-for="type, index of listTypeLabels" :value="index">{{ type }}</option>
                </select>
            </div>
        </template>
    </MethodDemoForm>
</template>