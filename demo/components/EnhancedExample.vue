<script setup lang="ts">
import { useEnhancedStore } from '../stores/enhanced-store'

const store = useEnhancedStore()
</script>

<template>
    <section>
        <h2>defineAStoreCtx</h2>
        <p>
            <code>defineAStoreCtx</code> from <code>pinia-plugin-subscription</code> gives a setup store access
            to plugin-added features. This example reads the enhanced store inside an action with
            <code>getEnhancedStore</code>, then toggles the demo plugin's state.
        </p>
        <p>State: {{ store.label }}</p>
        <button type="button" @click="store.toggle()">Toggle plugin state</button>
    </section>
</template>
