<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import AccountSettingsDialog from '@/components/AccountSettingsDialog.vue'
import FootprintDetailDialog from '@/components/FootprintDetailDialog.vue'
import FootprintFormDialog from '@/components/FootprintFormDialog.vue'
import FriendProfileDialog from '@/components/FriendProfileDialog.vue'
import FriendsDialog from '@/components/FriendsDialog.vue'
import LoginPage from '@/components/LoginPage.vue'
import MapPanel from '@/components/MapPanel.vue'
import PhotoWall from '@/components/PhotoWall.vue'
import { ApiError } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { useFootprintStore } from '@/stores/footprints'
import type { Footprint, FootprintFormMode, FriendProfile, SelectedPlace } from '@/types'
import { prepareImageForUpload } from '@/utils/image'

const store = useFootprintStore()
const auth = useAuthStore()

const formOpen = ref(false)
const formMode = ref<FootprintFormMode>('create')
const formFootprint = ref<Footprint | null>(null)
const formInitialPlace = ref<SelectedPlace | null>(null)

const detailOpen = ref(false)
const detailId = ref<number | null>(null)
const detailFootprint = computed(() => store.footprintById(detailId.value))

const photoPanelOpen = ref(false)
const photoFullscreen = ref(false)
const wallBackgroundBusy = ref(false)
const friendsOpen = ref(false)
const friendProfileOpen = ref(false)
const friendProfileFriend = ref<FriendProfile | null>(null)
const accountOpen = ref(false)

const toastMessage = ref('')
let toastTimer: number | undefined

function showToast(message: string) {
  window.clearTimeout(toastTimer)
  toastMessage.value = message
  toastTimer = window.setTimeout(() => {
    toastMessage.value = ''
  }, 2800)
}

function openCreate() {
  store.setHovered(null)
  formMode.value = 'create'
  formFootprint.value = null
  formInitialPlace.value = null
  formOpen.value = true
}

function openCreateAt(place: SelectedPlace) {
  store.setHovered(null)
  formMode.value = 'create'
  formFootprint.value = null
  formInitialPlace.value = { ...place }
  formOpen.value = true
}

function openDetail(id: number) {
  store.setHovered(null)
  detailId.value = id
  detailOpen.value = true
}

function closeDetail() {
  detailOpen.value = false
  store.setHovered(null)
}

function openEdit(footprint: Footprint) {
  detailOpen.value = false
  store.setHovered(null)
  formMode.value = 'edit'
  formFootprint.value = footprint
  formInitialPlace.value = null
  formOpen.value = true
}

function handleSaved(footprint: Footprint) {
  const wasEdit = formMode.value === 'edit'
  formOpen.value = false
  formInitialPlace.value = null
  store.upsertFootprint(footprint)
  showToast(wasEdit ? '足迹已经更新。' : '新的足迹已经钉到地图上。')
}

function handleVisibilityUpdated(footprint: Footprint) {
  store.upsertFootprint(footprint)
  showToast(
    footprint.visibility === 'friends'
      ? '已设为好友可见，好友现在可以在你的主页看到这段足迹。'
      : '已设为仅自己可见。',
  )
}

function closeForm() {
  formOpen.value = false
  formInitialPlace.value = null
}

function handleDeleted(id: number) {
  detailOpen.value = false
  store.removeFootprint(id)
  showToast('这段足迹已经删除。')
}

function togglePhotoPanel() {
  photoPanelOpen.value = !photoPanelOpen.value
  if (!photoPanelOpen.value) {
    photoFullscreen.value = false
    store.setHovered(null)
  }
}

function closePhotoPanel() {
  photoPanelOpen.value = false
  photoFullscreen.value = false
  store.setHovered(null)
}

function togglePhotoFullscreen() {
  photoFullscreen.value = !photoFullscreen.value
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (
    formOpen.value ||
    detailOpen.value ||
    friendsOpen.value ||
    friendProfileOpen.value ||
    accountOpen.value
  ) {
    return
  }
  if (photoPanelOpen.value && photoFullscreen.value) {
    photoFullscreen.value = false
    return
  }
  if (photoPanelOpen.value) closePhotoPanel()
}

async function handleLogout() {
  await auth.logout()
}

function openFriendProfile(friend: FriendProfile) {
  friendProfileFriend.value = friend
  friendProfileOpen.value = true
}

function closeFriendProfile() {
  friendProfileOpen.value = false
  friendProfileFriend.value = null
}

async function handleWallBackground(file: File) {
  if (wallBackgroundBusy.value) return
  wallBackgroundBusy.value = true
  try {
    const prepared = await prepareImageForUpload(file)
    await auth.updateWallBackground(prepared)
    showToast('照片墙背景已经更新。')
  } catch (error) {
    showToast(
      error instanceof ApiError || error instanceof Error
        ? error.message
        : '照片墙背景上传失败，请稍后重试。',
    )
  } finally {
    wallBackgroundBusy.value = false
  }
}

async function handlePhotoReorder(ids: number[]) {
  try {
    await store.reorderFootprints(ids)
    showToast('照片墙顺序已经保存。')
  } catch (error) {
    showToast(
      error instanceof ApiError ? error.message : '保存照片墙顺序失败，请稍后重试。',
    )
  }
}

function handleAuthExpired() {
  auth.clear()
}

const modalOpen = computed(
  () =>
    formOpen.value ||
    detailOpen.value ||
    friendsOpen.value ||
    friendProfileOpen.value ||
    accountOpen.value ||
    (photoPanelOpen.value && photoFullscreen.value),
)
watch(
  modalOpen,
  (isOpen) => {
    document.body.classList.toggle('modal-open', isOpen)
  },
  { immediate: true },
)

watch(
  () => auth.authenticated,
  (isAuthenticated) => {
    if (isAuthenticated) {
      void store.load()
    } else {
      store.reset()
    }
  },
  { immediate: true },
)

onMounted(() => {
  void auth.initialize()
  window.addEventListener('auth:expired', handleAuthExpired)
  window.addEventListener('keydown', handleGlobalKeydown)
})

onBeforeUnmount(() => {
  document.body.classList.remove('modal-open')
  window.clearTimeout(toastTimer)
  window.removeEventListener('auth:expired', handleAuthExpired)
  window.removeEventListener('keydown', handleGlobalKeydown)
})
</script>

<template>
  <div v-if="!auth.initialized" class="auth-loading" role="status" aria-live="polite">
    <span class="auth-loading-mark" aria-hidden="true"></span>
    <span>正在确认登录状态…</span>
  </div>

  <LoginPage v-else-if="!auth.authenticated" />

  <div
    v-else
    class="app-shell"
    :class="{ 'photo-fullscreen-open': photoPanelOpen && photoFullscreen }"
  >
    <div class="paper-grain" aria-hidden="true" />

    <AppHeader
      :photos-open="photoPanelOpen"
      :province-count="store.provinceCount"
      :city-count="store.cityCount"
      :stats-ready="store.loaded"
      :nickname="auth.user?.nickname ?? ''"
      :avatar-url="auth.user?.avatarUrl ?? null"
      @add="openCreate"
      @toggle-photos="togglePhotoPanel"
      @logout="handleLogout"
      @open-friends="friendsOpen = true"
      @open-account="accountOpen = true"
    />

    <main class="app-main">
      <div class="map-layout">
        <div class="map-frame">
          <MapPanel
            :footprints="store.footprints"
            :hovered-id="store.hoveredId"
            @hover="store.setHovered"
            @select="openDetail"
            @add-place="openCreateAt"
          />
        </div>

        <Transition name="photo-drawer">
          <aside
            v-if="photoPanelOpen"
            id="photo-panel"
            class="photo-drawer"
            :class="{ 'is-fullscreen': photoFullscreen }"
          >
            <PhotoWall
              :footprints="store.footprints"
              :hovered-id="store.hoveredId"
              :loading="store.loading"
              :loaded="store.loaded"
              :error="store.error"
              :fullscreen="photoFullscreen"
              :wall-background-url="auth.user?.wallBackgroundUrl ?? null"
              :wall-background-busy="wallBackgroundBusy"
              closable
              @hover="store.setHovered"
              @select="openDetail"
              @add="openCreate"
              @retry="store.load"
              @toggle-fullscreen="togglePhotoFullscreen"
              @wall-background="handleWallBackground"
              @reorder="handlePhotoReorder"
              @close="closePhotoPanel"
            />
          </aside>
        </Transition>
      </div>
    </main>

    <FootprintFormDialog
      :open="formOpen"
      :mode="formMode"
      :footprint="formFootprint"
      :initial-place="formInitialPlace"
      @close="closeForm"
      @saved="handleSaved"
    />

    <FootprintDetailDialog
      :open="detailOpen"
      :footprint="detailFootprint"
      @close="closeDetail"
      @edit="openEdit"
      @deleted="handleDeleted"
      @visibility-updated="handleVisibilityUpdated"
    />

    <FriendsDialog
      :open="friendsOpen"
      @close="friendsOpen = false"
      @open-profile="openFriendProfile"
    />

    <FriendProfileDialog
      :open="friendProfileOpen"
      :friend="friendProfileFriend"
      @close="closeFriendProfile"
    />

    <AccountSettingsDialog :open="accountOpen" @close="accountOpen = false" />

    <Transition name="toast">
      <div v-if="toastMessage" class="toast" role="status" aria-live="polite">
        {{ toastMessage }}
      </div>
    </Transition>
  </div>
</template>
