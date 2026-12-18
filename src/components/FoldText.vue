<template>
  <div v-if="text" class="fold">
    <p :class="{ clamp: !open && long }">{{ text }}</p>
    <button v-if="long" type="button" @click="open = !open">{{ open ? '收起' : '展开说明' }}</button>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'

const props = defineProps<{ text: string }>()
const open = ref(false)
const long = computed(() => props.text.length > 120 || props.text.split('\n').length > 4)

watch(() => props.text, () => {
  open.value = false
})
</script>

<style scoped>
.fold p {
  margin: 12px 0 0;
  color: var(--ink);
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
}

.clamp {
  display: -webkit-box;
  -webkit-line-clamp: 4;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

button {
  margin-top: 6px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  font-size: 13px;
  cursor: pointer;
}
</style>
