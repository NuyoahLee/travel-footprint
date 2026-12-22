<script setup lang="ts">
import type { Footprint } from '@/types'
import Icon from './Icon.vue'
import PhotoCard from './PhotoCard.vue'

defineProps<{
  footprints: Footprint[]
  hoveredId: number | null
  loading: boolean
  loaded: boolean
  error: string | null
  closable?: boolean
  fullscreen?: boolean
}>()

defineEmits<{
  (event: 'select', id: number): void
  (event: 'hover', id: number | null): void
  (event: 'add'): void
  (event: 'retry'): void
  (event: 'close'): void
  (event: 'toggleFullscreen'): void
}>()
</script>

<template>
  <section class="wall-panel photo-wall" aria-labelledby="photos-title">
    <header class="panel-head">
      <div>
        <p class="panel-eyebrow">Trail Notes</p>
        <h2 id="photos-title" class="panel-title">旅行照片</h2>
      </div>
      <div class="photo-panel-tools">
        <p class="panel-hint">点开照片，回到那一天</p>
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

      <div v-else class="photo-grid">
        <PhotoCard
          v-for="(footprint, index) in footprints"
          :key="footprint.id"
          :footprint="footprint"
          :index="index"
          :highlighted="hoveredId === footprint.id"
          @select="$emit('select', $event)"
          @hover="$emit('hover', $event)"
        />
      </div>
    </div>
  </section>
</template>
