<script setup>
import { ref } from 'vue'
import Example from './components/Example.vue'
import EnhancedExample from './components/EnhancedExample.vue'
import HydrationEnvironmentExample from './components/HydrationEnvironmentExample.vue'
import Header from './components/header/Header.vue'
import Lists from './components/examples/lists/Lists.vue'
import SectionSelector from './components/shared/SectionSelector.vue'

const sections = ['example', 'enhanced', 'hydration', 'lists']
const activeSection = ref("lists")

const experiments = Object.values(
  import.meta.glob('./components/experiment/ExperimentIndex.vue', { eager: true, import: 'default' })
)
</script>

<template>
  <Header />
  <main>
    <SectionSelector :active-section="activeSection" :sections="sections"
      @set-active-section="activeSection = $event" />

    <Example v-if="activeSection === 'example'" />
    <EnhancedExample v-if="activeSection === 'enhanced'" />
    <HydrationEnvironmentExample v-if="activeSection === 'hydration'" />
    <Lists v-if="activeSection === 'lists'" />

    <section v-if="experiments.length">
      <h2>Experiments (local)</h2>
      <component :is="experiment" v-for="(experiment, index) in experiments" :key="index" />
    </section>
  </main>
</template>

<style scoped></style>
