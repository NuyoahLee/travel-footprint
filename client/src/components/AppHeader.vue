<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import Icon from './Icon.vue'

const props = defineProps<{
  photosOpen: boolean
  provinceCount: number
  cityCount: number
  statsReady: boolean
  nickname: string
  avatarUrl: string | null
  avatarBusy: boolean
}>()

const emit = defineEmits<{
  (event: 'add'): void
  (event: 'togglePhotos'): void
  (event: 'logout'): void
  (event: 'avatar', file: File): void
  (event: 'openFriends'): void
}>()

const avatarInput = ref<HTMLInputElement | null>(null)
const avatarFailed = ref(false)
const avatarInitial = computed(() => props.nickname.trim().slice(0, 1) || '迹')

watch(
  () => props.avatarUrl,
  () => {
    avatarFailed.value = false
  },
)

function chooseAvatar() {
  if (!props.avatarBusy) avatarInput.value?.click()
}

function handleAvatarChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (file) emit('avatar', file)
}
</script>

<template>
  <header class="app-header">
    <div class="header-inner">
      <div class="brand-lockup">
        <span class="brand-emblem" aria-hidden="true"></span>
        <div class="brand-copy">
          <div class="brand-line">
            <span class="brand-name">迹忆</span>
            <span class="brand-kicker">Travel Atlas</span>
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
          <button
            type="button"
            class="header-avatar"
            :disabled="avatarBusy"
            :aria-label="avatarBusy ? '正在上传头像' : '更换头像'"
            :title="avatarBusy ? '正在上传头像…' : '点击更换头像'"
            @click="chooseAvatar"
          >
            <img
              v-if="avatarUrl && !avatarFailed"
              :src="avatarUrl"
              alt=""
              class="header-avatar-img"
              @error="avatarFailed = true"
            />
            <span v-else class="header-avatar-fallback">{{ avatarInitial }}</span>
            <span v-if="avatarBusy" class="header-avatar-loading" aria-hidden="true" />
          </button>
          <input
            ref="avatarInput"
            class="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
            tabindex="-1"
            @change="handleAvatarChange"
          />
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
          class="btn-secondary friends-toggle"
          aria-haspopup="dialog"
          aria-label="好友"
          title="好友"
          @click="$emit('openFriends')"
        >
          <Icon name="users" class="h-4 w-4" />
          <span class="hidden sm:inline">好友</span>
        </button>

        <button
          type="button"
          class="btn-secondary photo-toggle"
          :class="{ 'is-active': photosOpen }"
          :aria-label="photosOpen ? '收起照片墙' : '打开照片墙'"
          :aria-expanded="photosOpen"
          aria-controls="photo-panel"
          @click="$emit('togglePhotos')"
        >
          <Icon :name="photosOpen ? 'x' : 'image'" class="h-4 w-4" />
          <span class="hidden sm:inline">{{ photosOpen ? '收起照片' : '照片墙' }}</span>
          <span class="sm:hidden hide-compact">{{ photosOpen ? '收起' : '照片' }}</span>
        </button>

        <button
          class="btn-primary shrink-0"
          type="button"
          aria-label="添加足迹"
          @click="$emit('add')"
        >
          <Icon name="plus" class="h-4 w-4" />
          <span class="hidden sm:inline">添加足迹</span>
          <span class="sm:hidden hide-compact">添加</span>
        </button>
      </div>
    </div>
  </header>
</template>
