<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import type { Footprint } from '@/types'
import Icon from './Icon.vue'
import PhotoCard from './PhotoCard.vue'

const props = defineProps<{
  footprints: Footprint[]
  hoveredId: number | null
  loading: boolean
  loaded: boolean
  error: string | null
  closable?: boolean
  fullscreen?: boolean
  wallBackgroundUrl?: string | null
  wallBackgroundBusy?: boolean
}>()

const emit = defineEmits<{
  (event: 'select', id: number): void
  (event: 'hover', id: number | null): void
  (event: 'add'): void
  (event: 'retry'): void
  (event: 'close'): void
  (event: 'toggleFullscreen'): void
  (event: 'wallBackground', file: File): void
  (event: 'reorder', ids: number[]): void
}>()

const backgroundInput = ref<HTMLInputElement | null>(null)
const gridEl = ref<HTMLDivElement | null>(null)
const draggingIndex = ref<number | null>(null)
const overIndex = ref<number | null>(null)
let touchStartIndex: number | null = null
let touchStartX = 0
let touchStartY = 0
let touchTimer: number | undefined
let suppressClickUntil = 0
const wallBackgroundStyle = computed(() =>
  props.wallBackgroundUrl
    ? {
        backgroundImage: `linear-gradient(180deg, rgba(6, 16, 32, 0.78) 0%, rgba(6, 16, 32, 0.38) 42%, rgba(6, 16, 32, 0.7) 100%), url("${props.wallBackgroundUrl}")`,
      }
    : undefined,
)

function chooseWallBackground() {
  if (!props.wallBackgroundBusy) backgroundInput.value?.click()
}

function handleWallBackgroundChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) emit('wallBackground', file)
}

function resetDragState() {
  draggingIndex.value = null
  overIndex.value = null
  window.clearTimeout(touchTimer)
  touchTimer = undefined
  touchStartIndex = null
}

function finishReorder(targetIndex: number) {
  const from = draggingIndex.value
  if (from === null || targetIndex < 0 || targetIndex >= props.footprints.length) {
    resetDragState()
    return
  }
  if (from !== targetIndex) {
    const ids = props.footprints.map((footprint) => footprint.id)
    const [moved] = ids.splice(from, 1)
    if (moved !== undefined) ids.splice(targetIndex, 0, moved)
    emit('reorder', ids)
  }
  resetDragState()
}

function handleDragStart(event: DragEvent, index: number) {
  draggingIndex.value = index
  overIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(props.footprints[index]?.id ?? ''))
  }
}

function handleDragOver(event: DragEvent, index: number) {
  if (draggingIndex.value === null) return
  event.preventDefault()
  overIndex.value = index
}

function handleDrop(event: DragEvent, index: number) {
  if (draggingIndex.value === null) return
  event.preventDefault()
  suppressClickUntil = Date.now() + 500
  finishReorder(index)
}

function handleDragEnd() {
  suppressClickUntil = Date.now() + 400
  resetDragState()
}

function beginTouchDrag(index: number) {
  if (touchStartIndex === null) return
  draggingIndex.value = index
  overIndex.value = index
  suppressClickUntil = Date.now() + 1200
  navigator.vibrate?.(8)
}

function handleTouchStart(event: TouchEvent, index: number) {
  if (event.touches.length !== 1 || draggingIndex.value !== null) return
  const touch = event.touches[0]
  if (!touch) return
  touchStartIndex = index
  touchStartX = touch.clientX
  touchStartY = touch.clientY
  window.clearTimeout(touchTimer)
  touchTimer = window.setTimeout(() => {
    touchTimer = undefined
    beginTouchDrag(index)
  }, 350)
}

function handleTouchMove(event: TouchEvent) {
  if (touchStartIndex === null) return
  const touch = event.touches[0]
  if (!touch) return
  if (draggingIndex.value === null) {
    const distance = Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY)
    if (distance > 10) {
      window.clearTimeout(touchTimer)
      touchTimer = undefined
      touchStartIndex = null
    }
    return
  }
  event.preventDefault()
  const target = document
    .elementFromPoint(touch.clientX, touch.clientY)
    ?.closest<HTMLElement>('[data-photo-index]')
  const targetIndex = target?.dataset.photoIndex
  if (targetIndex === undefined) return
  const index = Number(targetIndex)
  if (Number.isInteger(index) && index >= 0 && index < props.footprints.length) {
    overIndex.value = index
  }
}

function handleTouchEnd() {
  window.clearTimeout(touchTimer)
  touchTimer = undefined
  if (draggingIndex.value !== null) {
    suppressClickUntil = Date.now() + 500
    finishReorder(overIndex.value ?? draggingIndex.value)
    return
  }
  touchStartIndex = null
}

function handleTouchCancel() {
  resetDragState()
}

function handleGridClickCapture(event: MouseEvent) {
  if (Date.now() < suppressClickUntil) {
    event.preventDefault()
    event.stopPropagation()
  }
}

watch(gridEl, (element, previous) => {
  previous?.removeEventListener('touchmove', handleTouchMove)
  element?.addEventListener('touchmove', handleTouchMove, { passive: false })
})

onBeforeUnmount(() => {
  window.clearTimeout(touchTimer)
  gridEl.value?.removeEventListener('touchmove', handleTouchMove)
})
</script>

<template>
  <section
    class="wall-panel photo-wall"
    aria-labelledby="photos-title"
    :style="wallBackgroundStyle"
  >
    <header class="panel-head">
      <div>
        <p class="panel-eyebrow">Trail Notes</p>
        <h2 id="photos-title" class="panel-title">旅行照片</h2>
      </div>
      <div class="photo-panel-tools">
        <p class="panel-hint">点开照片，回到那一天</p>
        <button
          type="button"
          class="photo-wall-bg-button"
          :disabled="wallBackgroundBusy"
          title="更换照片墙背景"
          @click="chooseWallBackground"
        >
          <Icon name="image" class="h-3.5 w-3.5" />
          <span>{{ wallBackgroundBusy ? '更换中…' : '更换背景' }}</span>
        </button>
        <input
          ref="backgroundInput"
          class="sr-only"
          type="file"
          accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
          tabindex="-1"
          @change="handleWallBackgroundChange"
        />
        <button
          v-if="closable"
          type="button"
          class="icon-button"
          :aria-label="fullscreen ? '退出照片墙全屏' : '全屏查看照片墙'"
          :aria-pressed="fullscreen"
          :title="fullscreen ? '退出全屏' : '全屏'"
          @click="$emit('toggleFullscreen')"
        >
          <Icon :name="fullscreen ? 'minimize' : 'maximize'" class="h-[18px] w-[18px]" />
        </button>
        <button
          v-if="closable"
          type="button"
          class="icon-button"
          aria-label="收起照片栏"
          @click="$emit('close')"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </div>
    </header>

    <div class="photo-scroll">
      <div v-if="loading && !loaded" class="photo-skeletons" aria-hidden="true">
        <div v-for="item in 4" :key="item" class="photo-skeleton" :style="{ '--skeleton-tilt': item % 2 === 0 ? '1deg' : '-1deg' }">
          <div class="skeleton-photo animate-pulse" />
        </div>
      </div>

      <div v-else-if="error" class="wall-message" role="alert">
        <Icon name="alert" class="h-5 w-5" />
        <p>{{ error }}</p>
        <button type="button" class="text-link" @click="$emit('retry')">再试一次</button>
      </div>

      <div v-else-if="!footprints.length" class="empty-wall">
        <svg
          class="empty-illustration"
          viewBox="0 0 240 176"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-hidden="true"
        >
          <rect x="30" y="24" width="180" height="128" rx="10" fill="#f3f6ff" stroke="#b7c7f5" stroke-dasharray="5 6" />
          <g transform="rotate(-4 120 86)">
            <rect x="76" y="42" width="112" height="100" rx="4" fill="#ffffff" stroke="#c9d5f7" />
            <rect x="85" y="51" width="94" height="67" rx="2" fill="#e7eeff" />
            <circle cx="154" cy="67" r="9" fill="#2f6bff" />
            <path d="m85 106 28-24 19 17 15-14 32 29v4H85v-12Z" fill="#9aafff" />
            <circle cx="132" cy="36" r="5" fill="#2f6bff" />
            <path d="M132 44v7" stroke="#2f6bff" stroke-width="2" stroke-linecap="round" />
            <rect x="90" y="127" width="52" height="4" rx="2" fill="#cfd9f6" />
          </g>
          <path d="M58 130c10-12 19-15 28-9" stroke="#93a9e8" stroke-width="2" stroke-linecap="round" />
          <path d="M52 141c7-6 13-8 20-6" stroke="#b7c7f5" stroke-width="2" stroke-linecap="round" />
        </svg>
        <h3 class="empty-title">墙上还空着</h3>
        <p class="empty-copy">
          上传第一段旅程的照片，它会和地图上的一枚图钉一起出现。
        </p>
        <button type="button" class="btn-secondary" @click="$emit('add')">
          <Icon name="plus" class="h-4 w-4" />
          钉下第一段旅程
        </button>
      </div>

      <div
        v-else
        ref="gridEl"
        class="photo-grid"
        @click.capture="handleGridClickCapture"
      >
        <div
          v-for="(footprint, index) in footprints"
          :key="footprint.id"
          class="photo-wall-item"
          :class="{
            'is-dragging': draggingIndex === index,
            'is-drop-target':
              draggingIndex !== null &&
              overIndex === index &&
              draggingIndex !== index,
          }"
          :data-photo-index="index"
          draggable="true"
          title="拖动调整照片墙顺序（手机长按拖动）"
          @dragstart="handleDragStart($event, index)"
          @dragover="handleDragOver($event, index)"
          @drop="handleDrop($event, index)"
          @dragend="handleDragEnd"
          @touchstart="handleTouchStart($event, index)"
          @touchend="handleTouchEnd"
          @touchcancel="handleTouchCancel"
        >
          <PhotoCard
            :footprint="footprint"
            :index="index"
            :highlighted="hoveredId === footprint.id"
            @select="$emit('select', $event)"
            @hover="$emit('hover', $event)"
          />
        </div>
      </div>
    </div>
  </section>
</template>
