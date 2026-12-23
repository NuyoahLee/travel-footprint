<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError, getFriendFootprints } from '@/api'
import type { Footprint, FriendProfile } from '@/types'
import FootprintDetailDialog from './FootprintDetailDialog.vue'
import Icon from './Icon.vue'
import MapPanel from './MapPanel.vue'

const props = defineProps<{
  open: boolean
  friend: FriendProfile | null
}>()

const emit = defineEmits<{
  (event: 'close'): void
}>()

const dialogEl = ref<HTMLDialogElement | null>(null)
const footprints = ref<Footprint[]>([])
const loading = ref(false)
const error = ref('')
const detailOpen = ref(false)
const detailId = ref<number | null>(null)

const detailFootprint = computed(
  () => footprints.value.find((footprint) => footprint.id === detailId.value) ?? null,
)
const initial = computed(() => props.friend?.nickname.trim().slice(0, 1) || '?')

function requestClose() {
  emit('close')
}

function handleCancel() {
  requestClose()
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogEl.value) requestClose()
}

function openDetail(id: number) {
  detailId.value = id
  detailOpen.value = true
}

async function loadFriendMap() {
  const friend = props.friend
  if (!friend) {
    footprints.value = []
    return
  }
  loading.value = true
  error.value = ''
  try {
    footprints.value = await getFriendFootprints(friend.id)
  } catch (caught) {
    footprints.value = []
    error.value =
      caught instanceof ApiError ? caught.message : '读取好友足迹地图失败，请稍后再试。'
  } finally {
    loading.value = false
  }
}

async function showDialog() {
  if (!props.open || !props.friend) return
  if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
  await nextTick()
  void loadFriendMap()
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      await nextTick()
      await showDialog()
    } else {
      detailOpen.value = false
      detailId.value = null
      if (dialogEl.value?.open) dialogEl.value.close()
    }
  },
)

watch(
  () => props.friend?.id,
  () => {
    if (props.open) void loadFriendMap()
  },
)

onMounted(() => {
  if (props.open) void nextTick().then(showDialog)
})

onBeforeUnmount(() => {
  if (dialogEl.value?.open) dialogEl.value.close()
})
</script>

<template>
  <dialog
    ref="dialogEl"
    class="modal-dialog"
    aria-labelledby="friend-profile-title"
    @cancel.prevent="handleCancel"
    @click="onBackdropClick"
  >
    <div v-if="friend && open" class="modal-card friend-profile-card">
      <header class="modal-head friend-profile-head">
        <div class="friend-profile-title">
          <span class="friend-initial friend-initial-lg" aria-hidden="true">{{ initial }}</span>
          <div class="min-w-0">
            <p class="modal-eyebrow">Traveler Profile</p>
            <h2 id="friend-profile-title" class="modal-title">{{ friend.nickname }}</h2>
            <p class="modal-subtitle">这里只显示 TA 对你开放且设为「好友可见」的足迹。</p>
          </div>
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭好友主页"
          @click="requestClose"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </header>

      <div class="friend-profile-body">
        <div v-if="loading" class="friend-profile-state">
          <span class="spinner" aria-hidden="true"></span>
          <span>正在读取好友的足迹地图…</span>
        </div>
        <div v-else-if="error" class="friend-profile-state friend-profile-error" role="alert">
          <Icon name="alert" class="h-5 w-5" />
          <span>{{ error }}</span>
          <button type="button" class="text-link" @click="loadFriendMap">重试</button>
        </div>
        <div v-else class="friend-profile-map-wrap">
          <MapPanel
            :footprints="footprints"
            :hovered-id="null"
            read-only
            @select="openDetail"
          />
          <div v-if="!footprints.length" class="friend-profile-empty">
            <span class="friend-profile-empty-icon" aria-hidden="true">
              <Icon name="map" class="h-6 w-6" />
            </span>
            <strong>还没有好友可见的足迹</strong>
            <p>当 TA 把某段足迹设为「好友可见」，并在账号设置里允许你查看时，会出现在这里。</p>
          </div>
          <p v-else class="friend-profile-count">
            共 {{ footprints.length }} 段好友可见足迹
          </p>
        </div>
      </div>
    </div>
  </dialog>

  <FootprintDetailDialog
    :open="detailOpen"
    :footprint="detailFootprint"
    read-only
    @close="detailOpen = false"
  />
</template>
