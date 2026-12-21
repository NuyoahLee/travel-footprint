<script setup lang="ts">
import Icon from './Icon.vue'
import { publicAsset } from '@/lib/supabase'

defineProps<{
  photosOpen: boolean
  provinceCount: number
  cityCount: number
  statsReady: boolean
  nickname: string
}>()

defineEmits<{
  (event: 'add'): void
  (event: 'togglePhotos'): void
  (event: 'logout'): void
}>()
</script>

<template>
  <header class="app-header">
    <div class="header-inner">
      <div class="brand-lockup">
        <span class="brand-emblem" aria-hidden="true">
          <img
            :src="publicAsset('images/iceland-glacier.jpg')"
            alt=""
            class="brand-emblem-img"
          />
        </span>
        <div class="brand-copy">
          <div class="brand-line">
            <span class="brand-name">迹忆</span>
            <span class="brand-kicker">Trail Journal</span>
          </div>
          <p class="brand-tagline">把走过的路，留在自己的地图上</p>
        </div>
      </div>

      <div
        v-if="statsReady"
        class="header-stats"
        :aria-label="`去过 ${provinceCount} 个省份，点亮 ${cityCount} 座城市`"
      >
        <span class="header-stats-kicker">Trail Record</span>
        <span class="header-stats-line">
          <span>去过 <strong>{{ provinceCount }}</strong> 个省份</span>
          <span class="header-stats-dot" aria-hidden="true">·</span>
          <span>点亮 <strong>{{ cityCount }}</strong> 座城市</span>
        </span>
      </div>

      <div class="header-actions">
        <div class="header-user" :title="nickname ? `当前账号：${nickname}` : '当前账号'">
          <span class="header-user-name">{{ nickname }}</span>
          <button
            type="button"
            class="header-logout"
            aria-label="退出登录"
            @click="$emit('logout')"
          >
            退出
          </button>
        </div>

        <button
          type="button"
          class="btn-secondary photo-toggle"
          :class="{ 'is-active': photosOpen }"
          :aria-expanded="photosOpen"
          aria-controls="photo-panel"
          @click="$emit('togglePhotos')"
        >
          <Icon :name="photosOpen ? 'x' : 'image'" class="h-4 w-4" />
          <span class="hidden sm:inline">{{ photosOpen ? '收起照片' : '照片墙' }}</span>
          <span class="sm:hidden">{{ photosOpen ? '收起' : '照片' }}</span>
        </button>

        <button class="btn-primary shrink-0" type="button" @click="$emit('add')">
          <Icon name="plus" class="h-4 w-4" />
          <span class="hidden sm:inline">添加足迹</span>
          <span class="sm:hidden">添加</span>
        </button>
      </div>
    </div>
  </header>
</template>
