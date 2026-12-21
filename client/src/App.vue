<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import FootprintDetailDialog from '@/components/FootprintDetailDialog.vue'
import FootprintFormDialog from '@/components/FootprintFormDialog.vue'
import LoginPage from '@/components/LoginPage.vue'
import MapPanel from '@/components/MapPanel.vue'
import PhotoWall from '@/components/PhotoWall.vue'
import { useAuthStore } from '@/stores/auth'
import { useFootprintStore } from '@/stores/footprints'
import type { Footprint, FootprintFormMode, SelectedPlace } from '@/types'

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
  if (!photoPanelOpen.value) store.setHovered(null)
}

function closePhotoPanel() {
  photoPanelOpen.value = false
  store.setHovered(null)
}

function handleGlobalKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (formOpen.value || detailOpen.value) return
  if (photoPanelOpen.value) closePhotoPanel()
}

async function handleLogout() {
  await auth.logout()
}

function handleAuthExpired() {
  auth.clear()
}

const modalOpen = computed(() => formOpen.value || detailOpen.value)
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

  <div v-else class="app-shell">
    <div class="paper-grain" aria-hidden="true" />

    <AppHeader
      :photos-open="photoPanelOpen"
      :province-count="store.provinceCount"
      :city-count="store.cityCount"
      :stats-ready="store.loaded"
      :nickname="auth.user?.nickname ?? ''"
      @add="openCreate"
      @toggle-photos="togglePhotoPanel"
      @logout="handleLogout"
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
          >
            <PhotoWall
              :footprints="store.footprints"
              :hovered-id="store.hoveredId"
              :loading="store.loading"
              :loaded="store.loaded"
              :error="store.error"
              closable
              @hover="store.setHovered"
              @select="openDetail"
              @add="openCreate"
              @retry="store.load"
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
    />

    <Transition name="toast">
      <div v-if="toastMessage" class="toast" role="status" aria-live="polite">
        {{ toastMessage }}
      </div>
    </Transition>
  </div>
</template>
