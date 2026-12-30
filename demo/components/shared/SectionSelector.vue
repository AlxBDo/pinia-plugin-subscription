<script setup lang="ts">
import type { PropType } from 'vue'

defineProps({
    activeSection: { type: String, required: true },
    sections: { type: Array as PropType<string[]>, required: true }
})

defineEmits<{ setActiveSection: [section: string] }>()
</script>

<template>
    <nav class="selector" aria-label="Demo examples">
        <button v-for="section in sections" :id="`show-${section}`" :key="section" type="button"
            :class="{ 'is-active-section': activeSection === section }" :aria-pressed="activeSection === section"
            @click="$emit('setActiveSection', section)">
            {{ section }}
        </button>
    </nav>
</template>

<style scoped>
.selector {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    padding: 0.75rem;
    margin: 1.5rem 0;
    border: 1px solid color-mix(in srgb, #646cff 35%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, #646cff 8%, transparent);
}

.selector button {
    flex: 1 1 auto;
    border-color: transparent;
    background: transparent;
    color: inherit;
    text-transform: capitalize;
}

.selector button:hover {
    border-color: #646cff;
}

.selector button.is-active-section {
    background: #646cff;
    color: #fff;
    font-weight: 700;
}
</style>