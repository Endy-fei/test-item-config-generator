<template>
  <div
    class="drop"
    :class="{ over: dragging, filled: !!fileName, bad: !!error }"
    @dragover.prevent="dragging = true"
    @dragleave.prevent="dragging = false"
    @drop.prevent="onDrop"
  >
    <input
      ref="input"
      class="hit"
      type="file"
      :accept="accept"
      :disabled="disabled"
      @change="onChange"
    />
    <div class="body">
      <template v-if="fileName">
        <strong>{{ fileName }}</strong>
        <p v-if="status">{{ status }}</p>
        <el-progress
          v-if="progress != null && progress < 1"
          :percentage="Math.min(99, Math.round(progress * 100))"
          :stroke-width="8"
          :show-text="false"
        />
        <button class="clear" type="button" :disabled="disabled" @click.stop="clear">移除</button>
      </template>
      <template v-else>
        <strong>{{ dragging ? '松开以上传' : '把文件拖到这里，或点击选择' }}</strong>
        <p>{{ hint }}</p>
      </template>
      <p v-if="error" class="err">{{ error }}</p>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'

defineProps<{
  accept: string
  hint: string
  fileName: string
  status: string
  progress: number | null
  error: string
  disabled?: boolean
}>()

const emit = defineEmits<{
  pick: [file: File]
  clear: []
}>()

const input = ref<HTMLInputElement | null>(null)
const dragging = ref(false)

function emitFile(file: File | null) {
  if (file) emit('pick', file)
}

function onChange(event: Event) {
  const target = event.target as HTMLInputElement
  emitFile(target.files && target.files[0] ? target.files[0] : null)
  target.value = ''
}

function onDrop(event: DragEvent) {
  dragging.value = false
  const list = event.dataTransfer?.files
  emitFile(list && list[0] ? list[0] : null)
}

function clear() {
  emit('clear')
}
</script>

<style scoped>
.drop {
  position: relative;
  min-height: 96px;
  padding: 16px;
  border: 1px dashed var(--line);
  border-radius: 12px;
  background: var(--paper);
}

.drop.over,
.drop.filled {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.drop.bad {
  border-color: var(--copper);
}

.hit {
  position: absolute;
  inset: 0;
  opacity: 0;
  cursor: pointer;
}

.hit:disabled {
  cursor: default;
}

.body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}

.body strong,
.body p {
  margin: 0;
  word-break: break-all;
}

.body p {
  color: var(--ink-soft);
  font-size: 12px;
  line-height: 1.5;
}

.err {
  color: var(--copper);
}

.clear {
  position: relative;
  z-index: 1;
  align-self: flex-start;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--accent-ink);
  cursor: pointer;
}
</style>
