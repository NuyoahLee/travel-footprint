<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  Map as MapLibreMap,
  Marker,
  NavigationControl,
  setWorkerUrl,
  type MapMouseEvent,
} from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import {
  ApiError,
  reverseGlobalGeocode,
  searchGlobalPlaces,
} from '@/api'
import type { Footprint, PlaceResult, SelectedPlace } from '@/types'
import { mapTilerStyleUrl } from '@/lib/maptiler'
import Icon from './Icon.vue'

setWorkerUrl(maplibreWorkerUrl)

const props = defineProps<{
  footprints: Footprint[]
  hoveredId: number | null
  readOnly?: boolean
}>()

const emit = defineEmits<{
  (event: 'select', id: number): void
  (event: 'hover', id: number | null): void
  (event: 'addPlace', place: SelectedPlace): void
  (event: 'close'): void
  (event: 'globe'): void
}>()

const GLOBAL_GLOBE_ENTER_ZOOM = 2.55

const mapEl = ref<HTMLDivElement | null>(null)
const mapReady = ref(false)
const mapError = ref('')
const actionMessage = ref('')
const searchQuery = ref('')
const searchResults = ref<PlaceResult[]>([])
const searchLoading = ref(false)
const searchSearched = ref(false)
const searchError = ref('')
const searchPanelOpen = ref(false)

let map: MapLibreMap | null = null
let markers: Marker[] = []
let searchTimer: number | undefined
let searchAbort: AbortController | null = null
let searchSequence = 0
let fitDone = false
let reverseAbort: AbortController | null = null
let globeRequested = false

const showSearchPanel = computed(
  () =>
    mapReady.value &&
    searchPanelOpen.value &&
    Boolean(searchQuery.value.trim()) &&
    (searchLoading.value || searchSearched.value || Boolean(searchError.value)),
)

function parseErrorMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : '操作失败，请稍后再试。'
}

function createMarkerElement(footprint: Footprint): HTMLButtonElement {
  const element = document.createElement('button')
  element.type = 'button'
  element.className = 'global-map-pin'
  element.dataset.footprintId = String(footprint.id)
  if (props.hoveredId === footprint.id) element.classList.add('is-hovered')
  element.setAttribute('aria-label', `查看足迹：${footprint.placeName}`)
  element.title = footprint.placeName
  const photo = footprint.photos[0]?.url
  if (photo) {
    const image = document.createElement('img')
    image.src = photo
    image.alt = ''
    image.draggable = false
    image.addEventListener('error', () => {
      image.remove()
      if (!element.querySelector('.global-map-pin-dot')) {
        const dot = document.createElement('span')
        dot.className = 'global-map-pin-dot'
        element.append(dot)
      }
    })
    element.append(image)
  } else {
    const dot = document.createElement('span')
    dot.className = 'global-map-pin-dot'
    element.append(dot)
  }
  element.addEventListener('click', (event) => {
    event.stopPropagation()
    emit('select', footprint.id)
  })
  element.addEventListener('mouseenter', () => emit('hover', footprint.id))
  element.addEventListener('mouseleave', () => emit('hover', null))
  return element
}

function clearMarkers() {
  for (const marker of markers) marker.remove()
  markers = []
}

function fitToFootprints() {
  if (!map || !props.footprints.length) return
  if (props.footprints.length === 1) {
    const only = props.footprints[0]
    map.jumpTo({ center: [only.lng, only.lat], zoom: 9 })
    return
  }
  const lngs = props.footprints.map((footprint) => footprint.lng)
  const lats = props.footprints.map((footprint) => footprint.lat)
  map.fitBounds(
    [
      [Math.min(...lngs), Math.min(...lats)],
      [Math.max(...lngs), Math.max(...lats)],
    ],
    { padding: 90, maxZoom: 8, duration: 0 },
  )
}

function syncMarkers() {
  if (!map || !mapReady.value) return
  clearMarkers()
  for (const footprint of props.footprints) {
    const element = createMarkerElement(footprint)
    const marker = new Marker({ element, anchor: 'bottom' })
      .setLngLat([footprint.lng, footprint.lat])
      .addTo(map)
    markers.push(marker)
  }
  if (!fitDone && props.footprints.length) {
    fitDone = true
    fitToFootprints()
  }
}

function syncHover() {
  for (const marker of markers) {
    const element = marker.getElement() as HTMLElement
    const id = Number(element.dataset.footprintId)
    element.classList.toggle('is-hovered', id === props.hoveredId)
  }
}

function openSearchPanel() {
  if (!props.readOnly && searchQuery.value.trim()) searchPanelOpen.value = true
}

function closeSearchPanelSoon() {
  window.setTimeout(() => {
    searchPanelOpen.value = false
  }, 140)
}

function resetSearch() {
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  searchAbort?.abort()
  searchAbort = null
  searchSequence += 1
  searchResults.value = []
  searchLoading.value = false
  searchSearched.value = false
  searchError.value = ''
}

async function runSearch(query: string) {
  const sequence = ++searchSequence
  searchAbort?.abort()
  const controller = new AbortController()
  searchAbort = controller
  searchResults.value = []
  searchSearched.value = false
  searchError.value = ''
  searchLoading.value = true
  searchPanelOpen.value = true
  try {
    const response = await searchGlobalPlaces(query, controller.signal)
    if (sequence !== searchSequence) return
    searchResults.value = response.results
    searchSearched.value = true
  } catch (error) {
    if (sequence !== searchSequence) return
    if (error instanceof Error && error.name === 'AbortError') return
    searchResults.value = []
    searchError.value =
      error instanceof ApiError ? error.message : '全球地点搜索失败，请稍后再试。'
    searchSearched.value = true
  } finally {
    if (sequence === searchSequence) searchLoading.value = false
  }
}

function handleSearchInput() {
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  const query = searchQuery.value.trim()
  if (!query) {
    resetSearch()
    searchPanelOpen.value = false
    return
  }
  searchPanelOpen.value = true
  searchTimer = window.setTimeout(() => {
    if (!searchQuery.value.trim()) return
    void runSearch(searchQuery.value.trim())
  }, 360)
}

function submitSearch() {
  const query = searchQuery.value.trim()
  if (!query) return
  window.clearTimeout(searchTimer)
  void runSearch(query)
}

function selectSearchResult(result: PlaceResult) {
  window.clearTimeout(searchTimer)
  searchPanelOpen.value = false
  searchQuery.value = result.name
  searchAbort?.abort()
  map?.flyTo({ center: [result.lng, result.lat], zoom: Math.max(map.getZoom(), 10), duration: 600 })
  emit('addPlace', {
    name: result.name,
    address: result.address,
    province: result.province,
    city: result.city,
    district: result.district,
    lng: result.lng,
    lat: result.lat,
    country: result.country ?? null,
    coordSystem: result.coordSystem ?? 'wgs84',
  })
}

async function handleMapClick(event: MapMouseEvent) {
  if (props.readOnly) return
  const { lng, lat } = event.lngLat
  actionMessage.value = '正在识别地点…'
  reverseAbort?.abort()
  const controller = new AbortController()
  reverseAbort = controller
  try {
    const place = await reverseGlobalGeocode(lng, lat, controller.signal)
    emit('addPlace', place)
  } catch (error) {
    if (error instanceof Error && error.name === 'AbortError') return
    actionMessage.value = parseErrorMessage(error)
    window.setTimeout(() => {
      if (actionMessage.value === '正在识别地点…') actionMessage.value = ''
    }, 3000)
    return
  }
  actionMessage.value = ''
}

function handleKeydown(event: KeyboardEvent) {
  if (event.key !== 'Escape') return
  if (document.querySelector('dialog[open]')) return
  if (searchPanelOpen.value) {
    searchPanelOpen.value = false
    return
  }
  emit('close')
}

onMounted(() => {
  const style = mapTilerStyleUrl()
  if (!style) {
    mapError.value = '全球地图 Key 尚未配置。'
    return
  }
  if (!mapEl.value) return
  try {
    map = new MapLibreMap({
      container: mapEl.value,
      style,
      center: [100, 20],
      zoom: 3.2,
      minZoom: 1,
      maxZoom: 18,
    })
    map.addControl(new NavigationControl({ showCompass: false }), 'bottom-right')
    const markReady = () => {
      if (!mapReady.value) {
        mapReady.value = true
        syncMarkers()
      }
    }
    map.on('style.load', markReady)
    map.on('load', markReady)
    map.on('click', (event) => {
      void handleMapClick(event)
    })
    map.on('zoomend', () => {
      if (props.readOnly || globeRequested || !map) return
      if (map.getZoom() <= GLOBAL_GLOBE_ENTER_ZOOM) {
        globeRequested = true
        emit('globe')
      }
    })
    map.on('error', (event) => {
      if (!mapReady.value) {
        mapError.value = '全球地图加载失败，请检查网络后重试。'
      }
      console.warn('[global-map]', event.error)
    })
  } catch (error) {
    mapError.value = '全球地图初始化失败，请稍后再试。'
    console.warn('[global-map] 初始化失败', error)
  }
  window.addEventListener('keydown', handleKeydown)
})

watch(
  () => props.footprints,
  () => syncMarkers(),
  { deep: true },
)

watch(
  () => props.hoveredId,
  () => syncHover(),
)

onBeforeUnmount(() => {
  window.clearTimeout(searchTimer)
  searchAbort?.abort()
  reverseAbort?.abort()
  window.removeEventListener('keydown', handleKeydown)
  clearMarkers()
  map?.remove()
  map = null
})
</script>

<template>
  <section
    class="global-map-layer"
    aria-label="全球旅行地图"
    :data-map-ready="mapReady"
    :data-footprints="footprints.length"
  >
    <div class="global-map-canvas">
      <div ref="mapEl" class="global-map-map"></div>
    </div>

    <div v-if="readOnly" class="global-map-mode-label">
      <span>好友的全球足迹</span>
    </div>

    <div v-else class="map-search global-map-search" role="search">
      <form class="map-search-bar" @submit.prevent="submitSearch">
        <span class="map-search-submit" aria-hidden="true">
          <Icon name="search" class="h-[18px] w-[18px]" />
        </span>
        <input
          v-model="searchQuery"
          type="search"
          class="map-search-input"
          placeholder="搜索泰国、日本等全球地点"
          aria-label="搜索全球地点"
          aria-autocomplete="list"
          :aria-expanded="showSearchPanel"
          autocomplete="off"
          enterkeyhint="search"
          @focus="openSearchPanel"
          @blur="closeSearchPanelSoon"
          @input="handleSearchInput"
          @keydown.esc="searchPanelOpen = false"
        />
        <span v-if="searchLoading" class="spinner map-search-spinner" aria-hidden="true" />
        <button
          v-else-if="searchQuery"
          type="button"
          class="map-search-clear"
          aria-label="清空全球地点搜索"
          @mousedown.prevent
          @click="searchQuery = ''; resetSearch(); searchPanelOpen = false"
        >
          <Icon name="x" class="h-4 w-4" />
        </button>
      </form>

      <div v-if="showSearchPanel" class="map-search-panel" role="listbox" aria-label="全球搜索结果">
        <template v-if="searchResults.length">
          <button
            v-for="result in searchResults"
            :key="result.id"
            type="button"
            class="map-search-result"
            role="option"
            @mousedown.prevent
            @click="selectSearchResult(result)"
          >
            <span class="result-pin" aria-hidden="true">
              <Icon name="pin" class="h-4 w-4" />
            </span>
            <span class="min-w-0 flex-1">
              <span class="map-search-name">{{ result.name }}</span>
              <span class="map-search-address">{{ result.address }}</span>
            </span>
          </button>
        </template>
        <p v-else-if="searchLoading" class="map-search-status">正在搜索全球地点…</p>
        <p v-else-if="searchError" class="map-search-status map-search-error" role="alert">
          {{ searchError }}
        </p>
        <p v-else-if="searchSearched" class="map-search-status">
          没有找到这个地点，试试更完整的城市名或景点名。
        </p>
      </div>
    </div>

    <button
      type="button"
      class="global-map-close"
      aria-label="关闭全球地图，回到中国地图"
      @click="$emit('close')"
    >
      <Icon name="x" class="h-[18px] w-[18px]" />
      <span>回到中国地图</span>
    </button>

    <div v-if="mapError" class="global-map-error" role="alert">
      <Icon name="alert" class="h-4 w-4" />
      <span>{{ mapError }}</span>
    </div>

    <p v-if="actionMessage" class="global-map-action" role="status">{{ actionMessage }}</p>

    <p class="global-map-hint">
      中国地图继续使用高德；全球地图显示海外足迹
    </p>
  </section>
</template>
