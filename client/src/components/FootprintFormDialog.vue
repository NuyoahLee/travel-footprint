<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ApiError,
  createFootprint,
  searchGlobalPlaces,
  searchPlaces,
  updateFootprint,
} from '@/api'
import type {
  Footprint,
  FootprintFormMode,
  FootprintVisibility,
  PlaceResult,
  SelectedPlace,
} from '@/types'
import Icon from './Icon.vue'
import {
  isSupportedImageFile,
  prepareImageForUpload,
} from '@/utils/image'

const props = defineProps<{
  open: boolean
  mode: FootprintFormMode
  footprint: Footprint | null
  initialPlace: SelectedPlace | null
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'saved', footprint: Footprint): void
}>()

const MAX_PHOTOS = 9

interface PhotoTile {
  key: string
  url: string
  kind: 'existing' | 'new'
  id?: number
  file?: File
}

const dialogEl = ref<HTMLDialogElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
const searchInput = ref<HTMLInputElement | null>(null)
const changeLocationButton = ref<HTMLButtonElement | null>(null)
const photoSection = ref<HTMLElement | null>(null)
const uploadGridEl = ref<HTMLElement | null>(null)

const title = ref('')
const visitedAt = ref('')
const note = ref('')
const selectedPlace = ref<SelectedPlace | null>(null)
const visibility = ref<FootprintVisibility>('friends')
const photoTiles = ref<PhotoTile[]>([])
const searchScope = ref<'china' | 'global'>('china')

const locationQuery = ref('')
const locationResults = ref<PlaceResult[]>([])
const locationSearching = ref(false)
const locationSearched = ref(false)
const locationError = ref('')
const locationPickerOpen = ref(true)
const dragging = ref(false)
const draggedTileIndex = ref<number | null>(null)
const dragOverTileIndex = ref<number | null>(null)

const photoError = ref('')
const processingPhotos = ref(false)
const saving = ref(false)
const formError = ref('')

let searchTimer: number | undefined
let searchSequence = 0
let searchAbort: AbortController | null = null
let touchStartIndex: number | null = null
let touchStartX = 0
let touchStartY = 0
let touchTimer: number | undefined

const isEdit = computed(() => props.mode === 'edit' && props.footprint !== null)
const totalPhotoCount = computed(() => photoTiles.value.length)
const canAddMorePhotos = computed(() => totalPhotoCount.value < MAX_PHOTOS)

const modalTitle = computed(() => (isEdit.value ? '编辑这段旅程' : '添加一段旅程'))
const modalEyebrow = computed(() => (isEdit.value ? 'Edit Footprint' : 'New Footprint'))
const modalSubtitle = computed(() =>
  isEdit.value
    ? '地点和照片不能少，其他内容都可以慢慢改。'
    : props.initialPlace
      ? '地点已经选好了，放上照片和文字就可以保存。'
      : '先放上照片，再选一个地点；文字可以以后慢慢补。',
)
const submitLabel = computed(() => (isEdit.value ? '保存修改' : '钉到地图上'))
const showLocationSummary = computed(
  () => !locationPickerOpen.value && selectedPlace.value !== null,
)
const searchUsesGlobal = computed(
  () => searchScope.value === 'global',
)

function makeKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function revokeNewPhotos() {
  for (const photo of photoTiles.value) {
    if (photo.kind === 'new') URL.revokeObjectURL(photo.url)
  }
  photoTiles.value = []
}

function resetSearchState() {
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  searchAbort?.abort()
  searchAbort = null
  searchSequence += 1
  locationResults.value = []
  locationSearching.value = false
  locationSearched.value = false
  locationError.value = ''
}

function initForm() {
  resetSearchState()
  revokeNewPhotos()
  resetTileTouch()
  photoError.value = ''
  formError.value = ''
  processingPhotos.value = false
  saving.value = false
  dragging.value = false

  if (props.mode === 'edit' && props.footprint) {
    title.value = props.footprint.title ?? ''
    visitedAt.value = props.footprint.visitedAt ?? ''
    note.value = props.footprint.note ?? ''
    visibility.value = props.footprint.visibility
    photoTiles.value = [...props.footprint.photos]
      .sort((first, second) => first.sortOrder - second.sortOrder)
      .map((photo) => ({
        key: `existing-${photo.id}`,
        url: photo.url,
        kind: 'existing' as const,
        id: photo.id,
      }))
    selectedPlace.value = {
      name: props.footprint.placeName,
      address: props.footprint.address ?? '',
      province: props.footprint.province,
      city: props.footprint.city,
      district: props.footprint.district,
      lng: props.footprint.lng,
      lat: props.footprint.lat,
      country: props.footprint.country,
      coordSystem: props.footprint.coordSystem,
    }
    searchScope.value = props.footprint.coordSystem === 'wgs84' ? 'global' : 'china'
    locationQuery.value = props.footprint.placeName
    locationPickerOpen.value = false
  } else if (props.initialPlace) {
    title.value = ''
    visitedAt.value = ''
    note.value = ''
    visibility.value = 'friends'
    selectedPlace.value = { ...props.initialPlace }
    searchScope.value = props.initialPlace.coordSystem === 'wgs84' ? 'global' : 'china'
    locationQuery.value = props.initialPlace.name
    locationPickerOpen.value = false
  } else {
    title.value = ''
    visitedAt.value = ''
    note.value = ''
    visibility.value = 'friends'
    selectedPlace.value = null
    searchScope.value = 'china'
    locationQuery.value = ''
    locationPickerOpen.value = true
  }
}

function openDialog() {
  if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
}

function requestClose() {
  if (saving.value) return
  emit('close')
}

function handleCancel() {
  if (saving.value) return
  requestClose()
}

function openFilePicker() {
  if (processingPhotos.value || saving.value) return
  if (!fileInput.value) return
  fileInput.value.value = ''
  fileInput.value.click()
}

function onFileInputChange(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  void addFiles(files)
}

function onDragEnter() {
  if (draggedTileIndex.value !== null) return
  dragging.value = true
}

function onDragOver(event: DragEvent) {
  if (draggedTileIndex.value !== null) return
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy'
  dragging.value = true
}

function onDragLeave(event: DragEvent) {
  if (draggedTileIndex.value !== null) return
  const current = event.currentTarget as HTMLElement | null
  if (current && event.relatedTarget instanceof Node && current.contains(event.relatedTarget)) {
    return
  }
  dragging.value = false
}

function onDrop(event: DragEvent) {
  if (draggedTileIndex.value !== null) return
  dragging.value = false
  const files = Array.from(event.dataTransfer?.files ?? [])
  void addFiles(files)
}

async function addFiles(files: File[]) {
  if (saving.value || processingPhotos.value || !files.length) return

  photoError.value = ''
  const supported = files.filter(isSupportedImageFile)
  if (!supported.length) {
    photoError.value = '请选择 JPG、PNG、WebP 或 HEIC 格式的照片。'
    return
  }

  const remaining = MAX_PHOTOS - totalPhotoCount.value
  if (remaining <= 0) {
    photoError.value = `最多只能放 ${MAX_PHOTOS} 张照片。`
    return
  }

  const selected = supported.slice(0, remaining)
  if (supported.length > remaining) {
    photoError.value = `最多 ${MAX_PHOTOS} 张照片，多出来的没有添加。`
  }

  processingPhotos.value = true
  const errors: string[] = []
  try {
    for (const file of selected) {
      try {
        const readyFile = await prepareImageForUpload(file)
        photoTiles.value.push({
          key: makeKey(),
          url: URL.createObjectURL(readyFile),
          kind: 'new',
          file: readyFile,
        })
      } catch (error) {
        errors.push(error instanceof Error ? error.message : '有照片处理失败。')
      }
    }
  } finally {
    processingPhotos.value = false
  }

  if (errors.length) {
    photoError.value = errors[0]
  }
}

function removeTile(tile: PhotoTile) {
  photoError.value = ''
  const index = photoTiles.value.findIndex((photo) => photo.key === tile.key)
  if (index < 0) return
  const [removed] = photoTiles.value.splice(index, 1)
  if (removed?.kind === 'new') URL.revokeObjectURL(removed.url)
}

function reorderPhotoTiles(from: number, to: number) {
  if (
    from < 0 ||
    to < 0 ||
    from >= photoTiles.value.length ||
    to >= photoTiles.value.length ||
    from === to
  ) {
    return
  }
  const reordered = [...photoTiles.value]
  const [moved] = reordered.splice(from, 1)
  if (moved) reordered.splice(to, 0, moved)
  photoTiles.value = reordered
  photoError.value = ''
}

function onTileDragStart(event: DragEvent, index: number) {
  if (saving.value || processingPhotos.value) {
    event.preventDefault()
    return
  }
  draggedTileIndex.value = index
  dragOverTileIndex.value = index
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'move'
    event.dataTransfer.setData('text/plain', String(index))
  }
}

function onTileDragOver(event: DragEvent, index: number) {
  if (draggedTileIndex.value === null) return
  event.preventDefault()
  event.stopPropagation()
  if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
  dragOverTileIndex.value = index
}

function onTileDrop(event: DragEvent, index: number) {
  if (draggedTileIndex.value === null) return
  event.preventDefault()
  event.stopPropagation()
  reorderPhotoTiles(draggedTileIndex.value, index)
  onTileDragEnd()
}

function onTileDragEnd() {
  draggedTileIndex.value = null
  dragOverTileIndex.value = null
}

function resetTileTouch() {
  window.clearTimeout(touchTimer)
  touchTimer = undefined
  touchStartIndex = null
  if (draggedTileIndex.value !== null) onTileDragEnd()
}

function beginTileTouchDrag(index: number) {
  if (touchStartIndex === null) return
  draggedTileIndex.value = index
  dragOverTileIndex.value = index
  navigator.vibrate?.(8)
}

function onTileTouchStart(event: TouchEvent, index: number) {
  if (
    saving.value ||
    processingPhotos.value ||
    event.touches.length !== 1 ||
    (event.target as Element | null)?.closest('button')
  ) {
    return
  }
  const touch = event.touches[0]
  if (!touch) return
  touchStartIndex = index
  touchStartX = touch.clientX
  touchStartY = touch.clientY
  window.clearTimeout(touchTimer)
  touchTimer = window.setTimeout(() => {
    touchTimer = undefined
    beginTileTouchDrag(index)
  }, 350)
}

function onTileTouchMove(event: TouchEvent) {
  if (touchStartIndex === null) return
  const touch = event.touches[0]
  if (!touch) return
  if (draggedTileIndex.value === null) {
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
  if (Number.isInteger(index) && index >= 0 && index < photoTiles.value.length) {
    dragOverTileIndex.value = index
  }
}

function onTileTouchEnd() {
  window.clearTimeout(touchTimer)
  touchTimer = undefined
  if (draggedTileIndex.value !== null && dragOverTileIndex.value !== null) {
    reorderPhotoTiles(draggedTileIndex.value, dragOverTileIndex.value)
  }
  resetTileTouch()
}

function onTileTouchCancel() {
  resetTileTouch()
}

function scheduleSearch(rawQuery: string) {
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  searchAbort?.abort()
  searchAbort = null
  searchSequence += 1
  locationResults.value = []
  locationSearching.value = false
  locationSearched.value = false
  locationError.value = ''

  const query = rawQuery.trim()
  if (!query) return
  searchTimer = window.setTimeout(() => {
    void runSearch(query)
  }, 380)
}

async function runSearch(query: string) {
  if (!locationPickerOpen.value) return

  const sequence = ++searchSequence
  searchAbort?.abort()
  const controller = new AbortController()
  searchAbort = controller
  locationResults.value = []
  locationSearched.value = false
  locationError.value = ''
  locationSearching.value = true

  try {
    const response = searchUsesGlobal.value
      ? await searchGlobalPlaces(query, controller.signal)
      : await searchPlaces(query, controller.signal)
    if (sequence !== searchSequence) return
    locationResults.value = response.results
    locationSearched.value = true
  } catch (error) {
    if (sequence !== searchSequence) return
    if (error instanceof Error && error.name === 'AbortError') return
    locationResults.value = []
    locationError.value =
      error instanceof ApiError ? error.message : '地点搜索失败，请稍后再试。'
    locationSearched.value = true
  } finally {
    if (sequence === searchSequence) {
      locationSearching.value = false
    }
  }
}

function runSearchNow() {
  if (!locationPickerOpen.value) return
  const query = locationQuery.value.trim()
  if (!query) return
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  void runSearch(query)
}

function setSearchScope(scope: 'china' | 'global') {
  if (searchScope.value === scope) return
  searchScope.value = scope
  locationResults.value = []
  locationSearched.value = false
  locationError.value = ''
  const query = locationQuery.value.trim()
  if (query) scheduleSearch(query)
}

async function openLocationPicker() {
  locationPickerOpen.value = true
  resetSearchState()
  locationQuery.value = ''
  await nextTick()
  searchInput.value?.focus()
}

async function cancelLocationPicker() {
  locationPickerOpen.value = false
  resetSearchState()
  locationQuery.value = selectedPlace.value?.name ?? ''
  await nextTick()
  changeLocationButton.value?.focus()
}

async function choosePlace(place: PlaceResult) {
  selectedPlace.value = {
    name: place.name,
    address: place.address,
    province: place.province,
    city: place.city,
    district: place.district,
    lng: place.lng,
    lat: place.lat,
    country: place.country ?? null,
    coordSystem: place.coordSystem,
  }
  locationPickerOpen.value = false
  locationError.value = ''
  resetSearchState()
  locationQuery.value = place.name
  await nextTick()
  changeLocationButton.value?.focus()
}

async function saveFootprint() {
  if (saving.value) return
  if (processingPhotos.value) {
    formError.value = '照片还在处理中，请稍等一下。'
    return
  }

  formError.value = ''
  photoError.value = ''
  locationError.value = ''
  let firstError = ''

  if (totalPhotoCount.value === 0) {
    photoError.value = '请至少放一张照片。'
    firstError = photoError.value
  }
  if (!selectedPlace.value) {
    locationError.value = '请选择一个地点。'
    if (!firstError) firstError = locationError.value
  }

  if (firstError) {
    formError.value = firstError
    await nextTick()
    if (!selectedPlace.value) {
      if (locationPickerOpen.value) searchInput.value?.focus()
      else changeLocationButton.value?.focus()
    } else {
      photoSection.value
        ?.querySelector<HTMLElement>('.photo-dropzone, .photo-add-tile')
        ?.focus()
    }
    return
  }

  const place = selectedPlace.value
  if (!place) return

  saving.value = true
  try {
    const payload = new FormData()
    payload.append('placeName', place.name)
    payload.append('address', place.address)
    payload.append('province', place.province ?? '')
    payload.append('city', place.city ?? '')
    payload.append('district', place.district ?? '')
    payload.append('country', place.country ?? '')
    payload.append('coordSystem', place.coordSystem ?? 'gcj02')
    payload.append('lng', String(place.lng))
    payload.append('lat', String(place.lat))
    payload.append('title', title.value)
    payload.append('visitedAt', visitedAt.value)
    payload.append('note', note.value)
    payload.append('visibility', visibility.value)

    if (isEdit.value && props.footprint) {
      const existingIds = photoTiles.value
        .filter((tile) => tile.kind === 'existing' && tile.id !== undefined)
        .map((tile) => tile.id as number)
      const newTiles = photoTiles.value.filter(
        (tile): tile is PhotoTile & { file: File } =>
          tile.kind === 'new' && Boolean(tile.file),
      )
      const newIndexByKey = new Map(
        newTiles.map((tile, index) => [tile.key, index]),
      )
      const photoOrder = photoTiles.value.map((tile) =>
        tile.kind === 'existing'
          ? `existing:${tile.id}`
          : `new:${newIndexByKey.get(tile.key)}`,
      )
      payload.append(
        'keepPhotoIds',
        JSON.stringify(existingIds),
      )
      payload.append('photoOrder', JSON.stringify(photoOrder))
      for (const photo of newTiles) {
        payload.append('photos', photo.file, photo.file.name)
      }
      const saved = await updateFootprint(props.footprint.id, payload)
      emit('saved', saved)
      return
    }

    for (const photo of photoTiles.value) {
      if (!photo.file) continue
      payload.append('photos', photo.file, photo.file.name)
    }
    const saved = await createFootprint(payload)
    emit('saved', saved)
  } catch (error) {
    formError.value =
      error instanceof ApiError ? error.message : '保存失败，请稍后再试。'
  } finally {
    saving.value = false
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      initForm()
      await nextTick()
      openDialog()
    } else {
      if (dialogEl.value?.open) dialogEl.value.close()
      resetSearchState()
      revokeNewPhotos()
    }
  },
)

watch(locationQuery, (value) => {
  if (!locationPickerOpen.value) return
  scheduleSearch(value)
})

watch([title, visitedAt, note, selectedPlace, totalPhotoCount, locationQuery], () => {
  formError.value = ''
})

watch(uploadGridEl, (element, previous) => {
  previous?.removeEventListener('touchmove', onTileTouchMove)
  element?.addEventListener('touchmove', onTileTouchMove, { passive: false })
})

onMounted(() => {
  if (!props.open) return
  initForm()
  void nextTick().then(openDialog)
})

onBeforeUnmount(() => {
  window.clearTimeout(touchTimer)
  uploadGridEl.value?.removeEventListener('touchmove', onTileTouchMove)
  resetSearchState()
  revokeNewPhotos()
})
</script>

<template>
  <dialog
    ref="dialogEl"
    class="modal-dialog"
    aria-labelledby="form-dialog-title"
    @cancel.prevent="handleCancel"
  >
    <form
      class="modal-card form-card"
      novalidate
      :aria-busy="saving"
      @submit.prevent="saveFootprint"
    >
      <header class="modal-head">
        <div class="min-w-0">
          <p class="modal-eyebrow">{{ modalEyebrow }}</p>
          <h2 id="form-dialog-title" class="modal-title">{{ modalTitle }}</h2>
          <p class="modal-subtitle">{{ modalSubtitle }}</p>
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭"
          :disabled="saving"
          @click="requestClose"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </header>

      <div class="modal-body">
        <section ref="photoSection" class="form-section">
          <div class="section-head">
            <span class="section-number" aria-hidden="true">01</span>
            <div>
              <h3 class="section-title">照片</h3>
              <p class="section-desc">
                至少一张，最多九张；第一张是封面，拖动照片可以调整顺序（手机长按拖动）。
              </p>
            </div>
          </div>

          <input
            ref="fileInput"
            class="sr-only"
            type="file"
            accept="image/*"
            multiple
            tabindex="-1"
            aria-hidden="true"
            @change="onFileInputChange"
          />

          <div
            class="photo-drop-area"
            :class="{ 'is-dragging': dragging }"
            :aria-busy="processingPhotos"
            @dragenter.prevent="onDragEnter"
            @dragover.prevent="onDragOver"
            @dragleave.prevent="onDragLeave"
            @drop.prevent="onDrop"
          >
            <button
              v-if="!photoTiles.length"
              type="button"
              class="photo-dropzone"
              :disabled="processingPhotos"
              autofocus
              @click="openFilePicker"
            >
              <span class="dropzone-icon" aria-hidden="true">
                <span v-if="processingPhotos" class="spinner" />
                <Icon v-else name="upload" class="h-[21px] w-[21px]" />
              </span>
              <span class="min-w-0">
                <span class="block text-sm font-semibold text-ink-800">
                  {{ processingPhotos ? '正在处理照片…' : '选择旅行照片' }}
                </span>
                <span class="mt-1 block text-xs leading-5 text-ink-500">
                  点击选择，或把照片拖到这里；支持 JPG / PNG / WebP / HEIC
                </span>
              </span>
            </button>

            <div v-else ref="uploadGridEl" class="upload-photo-grid">
              <div
                v-for="(tile, tileIndex) in photoTiles"
                :key="tile.key"
                class="photo-tile"
                :data-photo-index="tileIndex"
                :class="{
                  'is-cover': tileIndex === 0,
                  'is-dragging': draggedTileIndex === tileIndex,
                  'is-drop-target':
                    draggedTileIndex !== null &&
                    dragOverTileIndex === tileIndex &&
                    draggedTileIndex !== tileIndex,
                }"
                draggable="true"
                title="拖动调整照片顺序"
                @dragstart="onTileDragStart($event, tileIndex)"
                @dragover="onTileDragOver($event, tileIndex)"
                @drop="onTileDrop($event, tileIndex)"
                @dragend="onTileDragEnd"
                @touchstart="onTileTouchStart($event, tileIndex)"
                @touchend="onTileTouchEnd"
                @touchcancel="onTileTouchCancel"
              >
                <img :src="tile.url" alt="" decoding="async" draggable="false" />
                <span v-if="tileIndex === 0" class="photo-cover-tag">封面</span>
                <button
                  type="button"
                  class="photo-remove"
                  aria-label="移除这张照片"
                  @click="removeTile(tile)"
                >
                  <Icon name="x" class="h-3.5 w-3.5" />
                </button>
              </div>

              <button
                v-if="canAddMorePhotos"
                type="button"
                class="photo-add-tile"
                :disabled="processingPhotos"
                autofocus
                @click="openFilePicker"
              >
                <span v-if="processingPhotos" class="spinner" />
                <Icon v-else name="plus" class="h-5 w-5" />
                <span>{{ processingPhotos ? '处理中…' : '继续添加' }}</span>
              </button>
            </div>
          </div>
          <p v-if="photoError" class="field-error" role="alert">{{ photoError }}</p>
        </section>

        <section class="form-section">
          <div class="section-head">
            <span class="section-number" aria-hidden="true">02</span>
            <div>
              <h3 class="section-title">地点</h3>
              <p class="section-desc">搜索并选中一个地点，照片会钉在那里。</p>
            </div>
          </div>

          <div v-if="showLocationSummary && selectedPlace" class="selected-place">
            <span class="selected-place-icon" aria-hidden="true">
              <Icon name="pin" class="h-[17px] w-[17px]" />
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-sm font-semibold text-ink-800">
                {{ selectedPlace.name }}
              </p>
              <p v-if="selectedPlace.address" class="mt-0.5 line-clamp-2 text-xs leading-5 text-ink-500">
                {{ selectedPlace.address }}
              </p>
            </div>
            <button
              ref="changeLocationButton"
              type="button"
              class="text-link shrink-0"
              data-change-location
              @click="openLocationPicker"
            >
              更换
            </button>
          </div>

          <template v-else>
            <div
              v-if="locationPickerOpen"
              class="location-scope-toggle"
              role="group"
              aria-label="地点搜索范围"
            >
              <button
                type="button"
                class="location-scope-button"
                :class="{ 'is-active': searchScope === 'china' }"
                @click="setSearchScope('china')"
              >
                中国地图
              </button>
              <button
                type="button"
                class="location-scope-button"
                :class="{ 'is-active': searchScope === 'global' }"
                @click="setSearchScope('global')"
              >
                全球地图
              </button>
            </div>
            <div class="relative">
              <Icon
                name="search"
                class="pointer-events-none absolute left-[14px] top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-ink-400"
              />
              <input
                ref="searchInput"
                v-model="locationQuery"
                type="search"
                class="text-field search-input"
                :placeholder="
                  searchScope === 'global'
                    ? '搜索海外地点，例如：曼谷、东京'
                    : '搜索城市、景点或地址，例如：西湖'
                "
                autocomplete="off"
                enterkeyhint="search"
                aria-label="搜索地点"
                :aria-invalid="Boolean(locationError)"
                @keydown.enter.prevent="runSearchNow"
              />
              <span
                v-if="locationSearching"
                class="spinner absolute right-[15px] top-1/2 -translate-y-1/2"
                aria-hidden="true"
              />
            </div>

            <div v-if="locationPickerOpen && selectedPlace" class="mt-2 flex items-center justify-between gap-3 text-xs text-ink-500">
              <span class="min-w-0 truncate">
                还没选新地点，保存会继续使用「{{ selectedPlace.name }}」。
              </span>
              <button type="button" class="text-link shrink-0" @click="cancelLocationPicker">
                不换了
              </button>
            </div>

            <span class="sr-only" aria-live="polite">
              {{ locationSearching ? '正在搜索地点' : '' }}
            </span>

            <div v-if="locationResults.length" class="search-results">
              <button
                v-for="result in locationResults"
                :key="result.id"
                type="button"
                class="search-result"
                @click="choosePlace(result)"
              >
                <span class="result-pin" aria-hidden="true">
                  <Icon name="pin" class="h-4 w-4" />
                </span>
                <span class="min-w-0 flex-1">
                  <span class="block truncate text-sm font-semibold text-ink-800">
                    {{ result.name }}
                  </span>
                  <span class="mt-0.5 block line-clamp-2 text-xs leading-5 text-ink-500">
                    {{ result.address }}
                  </span>
                </span>
              </button>
            </div>

            <p
              v-else-if="locationSearching"
              class="search-status"
            >
              正在找这个地方…
            </p>
            <p
              v-else-if="locationSearched && locationQuery.trim() && !locationError"
              class="search-status"
            >
              没有找到这个地点。台湾地区可以试试「台北市」「垦丁国家公园」等完整名称。
            </p>
            <p
              v-else-if="!locationQuery.trim() && !locationError"
              class="search-status"
            >
              输入城市、景点或地址，再从结果里选择一个。
            </p>

            <p v-if="locationError" class="field-error" role="alert">{{ locationError }}</p>
          </template>
        </section>

        <section class="form-section">
          <div class="section-head">
            <span class="section-number" aria-hidden="true">03</span>
            <div>
              <div class="flex flex-wrap items-center gap-2">
                <h3 class="section-title">留一点文字</h3>
                <span class="optional-tag">选填</span>
              </div>
              <p class="section-desc">标题、日期和备注都可以以后再补。</p>
            </div>
          </div>

          <div class="grid gap-4 sm:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)]">
            <label class="block">
              <span class="field-label">标题</span>
              <input
                v-model="title"
                type="text"
                class="text-field mt-2"
                maxlength="80"
                placeholder="比如：在西湖边等一场日落"
              />
            </label>
            <label class="block">
              <span class="field-label">旅行日期</span>
              <input
                v-model="visitedAt"
                type="date"
                class="text-field mt-2"
              />
            </label>
          </div>

          <label class="mt-4 block">
            <span class="field-label">备注</span>
            <textarea
              v-model="note"
              class="text-field mt-2"
              rows="4"
              maxlength="5000"
              placeholder="这一段旅程发生了什么？也可以写攻略、路线、吃住推荐……"
            />
          </label>
        </section>

        <section class="form-section">
          <div class="section-head">
            <span class="section-number" aria-hidden="true">04</span>
            <div>
              <h3 class="section-title">谁可以看见</h3>
              <p class="section-desc">
                默认好友可见；如果只想自己看见，打开下面的「仅自己可见」开关。
              </p>
            </div>
          </div>

          <button
            type="button"
            class="visibility-switch-row"
            :class="{ 'is-private': visibility === 'private' }"
            role="switch"
            :aria-checked="visibility === 'private'"
            @click="visibility = visibility === 'private' ? 'friends' : 'private'"
          >
            <span class="visibility-switch-copy">
              <strong>仅自己可见</strong>
              <small>
                {{
                  visibility === 'private'
                    ? '只有你自己能看到这段足迹和照片'
                    : '当前默认好友可见，通过好友申请的朋友可以查看'
                }}
              </small>
            </span>
            <span class="visibility-switch-track" aria-hidden="true">
              <span class="visibility-switch-thumb"></span>
            </span>
          </button>
        </section>
      </div>

      <footer class="modal-foot">
        <p v-if="formError" class="modal-error" role="alert">
          <Icon name="alert" class="mt-0.5 h-4 w-4 shrink-0" />
          <span>{{ formError }}</span>
        </p>
        <span v-else class="modal-footnote">照片和地点是必填的。</span>

        <div class="flex shrink-0 items-center gap-2">
          <button
            type="button"
            class="btn-ghost"
            :disabled="saving"
            @click="requestClose"
          >
            取消
          </button>
          <button
            type="submit"
            class="btn-primary"
            :disabled="saving || processingPhotos"
          >
            <span v-if="saving" class="spinner spinner-light" aria-hidden="true" />
            <Icon v-else name="pin" class="h-4 w-4" />
            {{ saving ? '正在保存…' : submitLabel }}
          </button>
        </div>
      </footer>
    </form>
  </dialog>
</template>
