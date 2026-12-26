<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError, getAppConfig, reverseGeocode, searchPlaces } from '@/api'
import type { Footprint, PlaceResult, SelectedPlace } from '@/types'
import { footprintHeading, formatLongDate } from '@/utils/format'
import { loadAmap } from '@/utils/amap'
import { loadCobeScript } from '@/utils/cobe'
import { publicAsset } from '@/lib/supabase'
import Icon from './Icon.vue'
import WorldGlobe from './WorldGlobe.vue'

const GlobalMap = defineAsyncComponent(() => import('./GlobalMap.vue'))

const props = defineProps<{
  footprints: Footprint[]
  hoveredId: number | null
  readOnly?: boolean
}>()

const emit = defineEmits<{
  (event: 'select', id: number): void
  (event: 'hover', id: number | null): void
  (event: 'addPlace', place: SelectedPlace): void
}>()

const INITIAL_CENTER: [number, number] = [104.2, 36]
const INITIAL_ZOOM = 4
const GLOBE_ENTER_ZOOM = 2.55
const MAP_RETURN_MIN_ZOOM = 3.6
const SEARCH_DEBOUNCE_MS = 420

const mapEl = ref<HTMLDivElement | null>(null)
const mapStatus = ref<'loading' | 'ready' | 'error'>('loading')
const mapError = ref('高德地图加载失败，请稍后重试。')
const searchRootEl = ref<HTMLDivElement | null>(null)
const searchInputEl = ref<HTMLInputElement | null>(null)
const searchQuery = ref('')
const searchResults = ref<PlaceResult[]>([])
const searchLoading = ref(false)
const searchSearched = ref(false)
const searchError = ref('')
const searchPanelOpen = ref(false)
const globeMode = ref(false)
const globeClosing = ref(false)
const globeRef = ref<InstanceType<typeof WorldGlobe> | null>(null)
const globalMapOpen = ref(false)

let AMap: any = null
let map: any = null
let infoWindow: any = null
let normalIcon: any = null
let activeIcon: any = null
let draftIcon: any = null
let resizeObserver: ResizeObserver | null = null
let suppressMapClickUntil = 0
let pendingInitialFit = false
let infoWindowMode: 'none' | 'footprint' | 'draft' = 'none'
let draftMarker: any = null
let draftPlace: SelectedPlace | null = null
let draftLoading = false
let draftError = ''
let draftSequence = 0
let draftAbort: AbortController | null = null
let searchTimer: number | undefined
let searchAbort: AbortController | null = null
let searchSequence = 0
let suppressGlobeUntil = 0
let globeReturnZoom = INITIAL_ZOOM
let globeReturnCenter: [number, number] = INITIAL_CENTER
let globeReturnGlobal = false
let wheelGlobeTimer: number | undefined
let wheelListenerAttached = false
const markers = new Map<number, any>()

const showSearchPanel = computed(() => searchPanelOpen.value && mapStatus.value === 'ready')
const globalFootprints = computed(() =>
  props.footprints.filter((footprint) => footprint.coordSystem === 'wgs84'),
)
const chinaFootprints = computed(() =>
  props.footprints.filter((footprint) => footprint.coordSystem !== 'wgs84'),
)

const globeMarkers = computed(() => {
  const grouped = new Map<string, { lng: number; lat: number; count: number }>()
  for (const footprint of props.footprints) {
    if (!Number.isFinite(footprint.lng) || !Number.isFinite(footprint.lat)) continue
    const key = `${footprint.lng.toFixed(2)},${footprint.lat.toFixed(2)}`
    const existing = grouped.get(key)
    if (existing) existing.count += 1
    else {
      grouped.set(key, {
        lng: Number(footprint.lng.toFixed(2)),
        lat: Number(footprint.lat.toFixed(2)),
        count: 1,
      })
    }
  }
  return [...grouped.values()]
    .slice(0, 80)
    .map((point) => ({
      location: [point.lat, point.lng] as [number, number],
      size: point.count > 2 ? 0.068 : point.count > 1 ? 0.06 : 0.052,
    }))
})

const globeArcs = computed(() => {
  const ordered = [...props.footprints]
    .filter(
      (footprint) =>
        Number.isFinite(footprint.lng) && Number.isFinite(footprint.lat),
    )
    .sort((first, second) =>
      (first.visitedAt ?? '0000').localeCompare(second.visitedAt ?? '0000'),
    )
    .slice(-14)
  const arcs: Array<{
    from: [number, number]
    to: [number, number]
  }> = []
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1]
    const current = ordered[index]
    if (!previous || !current) continue
    if (
      Math.abs(previous.lng - current.lng) < 0.05 &&
      Math.abs(previous.lat - current.lat) < 0.05
    ) {
      continue
    }
    arcs.push({
      from: [previous.lat, previous.lng],
      to: [current.lat, current.lng],
    })
  }
  return arcs.slice(-10)
})

function fullAddress(footprint: Footprint): string {
  return (
    footprint.address?.trim() ||
    [footprint.province, footprint.city, footprint.district]
      .filter(Boolean)
      .join(' ') ||
    footprint.placeName
  )
}

function footprintPlace(footprint: Footprint): SelectedPlace {
  return {
    name: footprint.placeName,
    address: fullAddress(footprint),
    province: footprint.province,
    city: footprint.city,
    district: footprint.district,
    lng: footprint.lng,
    lat: footprint.lat,
    country: footprint.country,
    coordSystem: footprint.coordSystem,
  }
}

function closeInfoWindow() {
  infoWindow?.close()
  infoWindowMode = 'none'
}

function resetMapSearch() {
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

function clearDraft(closeCard = true) {
  draftSequence += 1
  draftAbort?.abort()
  draftAbort = null
  draftPlace = null
  draftLoading = false
  draftError = ''
  if (draftMarker && map) {
    map.remove(draftMarker)
  }
  draftMarker = null
  if (closeCard && infoWindowMode === 'draft') closeInfoWindow()
}

function clearMapObjects() {
  globeMode.value = false
  globeClosing.value = false
  globalMapOpen.value = false
  globeReturnGlobal = false
  window.clearTimeout(wheelGlobeTimer)
  if (wheelListenerAttached && mapEl.value) {
    mapEl.value.removeEventListener('wheel', handleMapWheel, true)
    wheelListenerAttached = false
  }
  resetMapSearch()
  searchPanelOpen.value = false
  clearDraft()
  closeInfoWindow()
  markers.clear()
  resizeObserver?.disconnect()
  resizeObserver = null
  if (map) {
    map.destroy()
    map = null
  }
  infoWindow = null
  normalIcon = null
  activeIcon = null
  draftIcon = null
}

function openGlobe(fromGlobal = false) {
  if (!map || mapStatus.value !== 'ready' || globeMode.value || globalMapOpen.value) return
  window.clearTimeout(wheelGlobeTimer)
  const center = map.getCenter?.()
  if (center && typeof center.getLng === 'function') {
    globeReturnCenter = [Number(center.getLng()), Number(center.getLat())]
  }
  globeReturnZoom = Math.max(
    Number(map.getZoom?.() ?? INITIAL_ZOOM),
    MAP_RETURN_MIN_ZOOM,
  )
  clearDraft()
  closeInfoWindow()
  searchPanelOpen.value = false
  searchInputEl.value?.blur()
  globeClosing.value = false
  globeMode.value = true
  globeReturnGlobal = fromGlobal
}

function openGlobalMap() {
  if (globeMode.value || globalMapOpen.value) return
  clearDraft()
  closeInfoWindow()
  searchPanelOpen.value = false
  searchInputEl.value?.blur()
  globalMapOpen.value = true
}

function closeGlobalMap() {
  globalMapOpen.value = false
}

function closeGlobe() {
  if (!globeMode.value || globeClosing.value) return
  globeClosing.value = true
  suppressGlobeUntil = Date.now() + 1400
  window.clearTimeout(wheelGlobeTimer)
  let finished = false
  const finish = () => {
    if (finished) return
    finished = true
    globeMode.value = false
    globeClosing.value = false
    suppressGlobeUntil = Date.now() + 1000
    if (globeReturnGlobal) {
      globeReturnGlobal = false
      globalMapOpen.value = true
      return
    }
    window.setTimeout(() => {
      if (!map || !AMap || globeMode.value) return
      map.setZoomAndCenter?.(
        globeReturnZoom,
        new AMap.LngLat(globeReturnCenter[0], globeReturnCenter[1]),
        true,
      )
    }, 0)
  }

  if (
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    !globeRef.value
  ) {
    finish()
    return
  }

  const fallback = window.setTimeout(finish, 800)
  void globeRef.value
    .collapse(340)
    .then(() => {
      window.clearTimeout(fallback)
      finish()
    })
    .catch(() => {
      window.clearTimeout(fallback)
      finish()
    })
}

function handleGlobalMapGlobe() {
  if (props.readOnly) return
  globalMapOpen.value = false
  openGlobe(true)
}

function handleGlobeWheel(event: WheelEvent) {
  if (event.deltaY < 0) closeGlobe()
}

function handleGlobeDoubleClick(event: MouseEvent) {
  if ((event.target as Element | null)?.closest('button')) return
  closeGlobe()
}

function handleZoomEnd() {
  if (props.readOnly) return
  if (!map || globeMode.value || Date.now() < suppressGlobeUntil) return
  if (Number(map.getZoom()) <= GLOBE_ENTER_ZOOM) openGlobe()
}

function handleMapWheel(event: WheelEvent) {
  if (
    props.readOnly ||
    globeMode.value ||
    mapStatus.value !== 'ready' ||
    !map ||
    Date.now() < suppressGlobeUntil ||
    event.deltaY <= 0
  ) {
    return
  }
  if (Number(map.getZoom()) > GLOBE_ENTER_ZOOM + 0.1) return
  window.clearTimeout(wheelGlobeTimer)
  wheelGlobeTimer = window.setTimeout(() => {
    if (
      !globeMode.value &&
      map &&
      mapStatus.value === 'ready' &&
      Number(map.getZoom()) <= GLOBE_ENTER_ZOOM + 0.1
    ) {
      openGlobe()
    }
  }, 220)
}

function zoomMap(direction: 1 | -1) {
  if (!map || globeMode.value) return
  const current = Number(map.getZoom())
  if (!props.readOnly && direction < 0 && current <= GLOBE_ENTER_ZOOM + 0.35) {
    openGlobe()
    return
  }
  if (direction > 0) map.zoomIn?.()
  else map.zoomOut?.()
}

function buildInfoContent(footprint: Footprint): HTMLElement {
  const card = document.createElement('div')
  card.className = 'amap-info-card'

  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.className = 'amap-info-close'
  closeButton.setAttribute('aria-label', '关闭地点信息')
  closeButton.textContent = '×'
  closeButton.addEventListener('click', (event) => {
    event.stopPropagation()
    closeInfoWindow()
  })

  const title = document.createElement('p')
  title.className = 'amap-info-title'
  title.textContent = footprintHeading(footprint)

  const address = document.createElement('p')
  address.className = 'amap-info-address'
  address.textContent = fullAddress(footprint)

  const dateText = formatLongDate(footprint.visitedAt)
  const meta = document.createElement('p')
  meta.className = 'amap-info-meta'
  meta.textContent = dateText

  const action = document.createElement('button')
  action.type = 'button'
  action.className = 'amap-info-action'
  action.textContent = props.readOnly ? '查看详情' : '查看照片'
  action.addEventListener('click', (event) => {
    event.stopPropagation()
    closeInfoWindow()
    emit('select', footprint.id)
  })

  const zoomButton = document.createElement('button')
  zoomButton.type = 'button'
  zoomButton.className = 'amap-info-zoom'
  zoomButton.textContent = '放大到这里'
  zoomButton.addEventListener('click', (event) => {
    event.stopPropagation()
    closeInfoWindow()
    if (typeof map?.setZoomAndCenter === 'function') {
    map.setZoomAndCenter(15, new AMap.LngLat(footprint.lng, footprint.lat), true)
    }
  })

  const addButton = document.createElement('button')
  addButton.type = 'button'
  addButton.className = 'amap-info-add'
  addButton.textContent = '添加足迹'
  addButton.addEventListener('click', (event) => {
    event.stopPropagation()
    closeInfoWindow()
    emit('addPlace', footprintPlace(footprint))
  })

  const actions = document.createElement('div')
  actions.className = 'amap-info-actions'
  actions.append(action)
  if (!props.readOnly) actions.append(addButton)
  actions.append(zoomButton)

  card.addEventListener('click', (event) => event.stopPropagation())
  card.append(closeButton, title, address)
  if (dateText) card.append(meta)
  card.append(actions)
  return card
}

function buildDraftContent(): HTMLElement {
  const card = document.createElement('div')
  card.className = 'amap-info-card amap-info-draft'

  const closeButton = document.createElement('button')
  closeButton.type = 'button'
  closeButton.className = 'amap-info-close'
  closeButton.setAttribute('aria-label', '关闭地点信息')
  closeButton.textContent = '×'
  closeButton.addEventListener('click', (event) => {
    event.stopPropagation()
    closeInfoWindow()
  })

  const kicker = document.createElement('p')
  kicker.className = 'amap-info-kicker'
  kicker.textContent = draftPlace ? 'New Place' : 'Map Pick'

  const title = document.createElement('p')
  title.className = 'amap-info-title'
  title.textContent = draftLoading
    ? '正在识别这个位置…'
    : draftPlace?.name || '这个位置暂时没有可用地址'

  const address = document.createElement('p')
  address.className =
    draftPlace || draftLoading
      ? 'amap-info-address'
      : 'amap-info-address amap-info-error'
  address.textContent = draftLoading
    ? '正在根据地图坐标获取详细地址…'
    : draftPlace?.address || draftError || '可以换个位置再点一次。'

  const place = draftPlace
  card.append(closeButton, kicker, title, address)

  if (place) {
    const addButton = document.createElement('button')
    addButton.type = 'button'
    addButton.className = 'amap-info-action'
    addButton.textContent = '添加足迹'
    addButton.addEventListener('click', (event) => {
      event.stopPropagation()
      closeInfoWindow()
      clearDraft()
      emit('addPlace', { ...place })
    })
    const actions = document.createElement('div')
    actions.className = 'amap-info-actions'
    actions.append(addButton)
    card.append(actions)
  }

  card.addEventListener('click', (event) => event.stopPropagation())
  return card
}

function ensureDraftMarker(lng: number, lat: number) {
  if (!AMap || !map || !draftIcon) return
  if (!draftMarker) {
    draftMarker = new AMap.Marker({
      position: [lng, lat],
      icon: draftIcon,
      anchor: 'bottom-center',
      title: '待添加的地点',
      zIndex: 300,
    })
    draftMarker.on('click', (event: { stopPropagation?: () => void }) => {
      if (typeof event?.stopPropagation === 'function') event.stopPropagation()
      suppressMapClickUntil = Date.now() + 350
      openDraftInfoWindow()
    })
    map.add(draftMarker)
    return
  }
  draftMarker.setPosition([lng, lat])
}

function openDraftInfoWindow() {
  if (!AMap || !map || !infoWindow || !draftMarker) return
  suppressMapClickUntil = Date.now() + 350
  infoWindow.setContent(buildDraftContent())
  infoWindow.open(map, draftMarker.getPosition())
  infoWindowMode = 'draft'
}

function showDraftPlace(place: SelectedPlace, focus = false) {
  clearDraft()
  closeInfoWindow()
  draftPlace = { ...place }
  draftLoading = false
  draftError = ''
  ensureDraftMarker(place.lng, place.lat)
  if (focus && map && AMap) {
    map.setZoomAndCenter(15, new AMap.LngLat(place.lng, place.lat), true)
  }
  openDraftInfoWindow()
}

function startMapDraft(lng: number, lat: number) {
  searchQuery.value = ''
  resetMapSearch()
  searchPanelOpen.value = false
  searchInputEl.value?.blur()
  clearDraft()
  closeInfoWindow()
  const sequence = ++draftSequence
  draftPlace = null
  draftLoading = true
  draftError = ''
  ensureDraftMarker(lng, lat)
  openDraftInfoWindow()

  const controller = new AbortController()
  draftAbort = controller
  void reverseGeocode(lng, lat, controller.signal)
    .then((place) => {
      if (sequence !== draftSequence) return
      draftAbort = null
      draftLoading = false
      draftError = ''
      draftPlace = { ...place }
      if (infoWindowMode === 'draft') openDraftInfoWindow()
    })
    .catch((error) => {
      if (sequence !== draftSequence) return
      if (error instanceof Error && error.name === 'AbortError') return
      draftAbort = null
      draftLoading = false
      draftPlace = null
      draftError =
        error instanceof ApiError
          ? error.message
          : '暂时无法识别这个位置的地址，请再试一次。'
      if (infoWindowMode === 'draft') openDraftInfoWindow()
    })
}

function handleSearchInput() {
  searchPanelOpen.value = true
  scheduleMapSearch()
}

function openSearchPanel() {
  searchPanelOpen.value = true
}

function handleSearchBlur() {
  window.setTimeout(() => {
    if (!searchRootEl.value?.contains(document.activeElement)) {
      searchPanelOpen.value = false
    }
  }, 140)
}

function handleSearchEscape(event: KeyboardEvent) {
  searchPanelOpen.value = false
  searchInputEl.value?.blur()
  event.stopPropagation()
}

function scheduleMapSearch() {
  resetMapSearch()
  const query = searchQuery.value.trim()
  if (!query) return
  searchLoading.value = true
  searchTimer = window.setTimeout(() => {
    searchTimer = undefined
    searchLoading.value = false
    void runMapSearch(query)
  }, SEARCH_DEBOUNCE_MS)
}

async function runMapSearch(query: string) {
  const sequence = ++searchSequence
  searchAbort?.abort()
  const controller = new AbortController()
  searchAbort = controller
  searchResults.value = []
  searchSearched.value = false
  searchError.value = ''
  searchLoading.value = true

  try {
    const response = await searchPlaces(query, controller.signal)
    if (sequence !== searchSequence) return
    searchResults.value = response.results
    searchSearched.value = true
  } catch (error) {
    if (sequence !== searchSequence) return
    if (error instanceof Error && error.name === 'AbortError') return
    searchResults.value = []
    searchError.value =
      error instanceof ApiError ? error.message : '地点搜索失败，请稍后再试。'
    searchSearched.value = true
  } finally {
    if (sequence === searchSequence) searchLoading.value = false
  }
}

function submitMapSearch() {
  const query = searchQuery.value.trim()
  if (!query) {
    searchPanelOpen.value = true
    searchInputEl.value?.focus()
    return
  }
  window.clearTimeout(searchTimer)
  searchTimer = undefined
  searchPanelOpen.value = true
  void runMapSearch(query)
}

function clearMapSearch() {
  searchQuery.value = ''
  resetMapSearch()
  searchPanelOpen.value = true
  searchInputEl.value?.focus()
  clearDraft()
}

function selectSearchResult(result: PlaceResult) {
  searchPanelOpen.value = false
  searchQuery.value = result.name
  resetMapSearch()
  searchInputEl.value?.blur()
  showDraftPlace(
  {
      name: result.name,
      address: result.address,
      province: result.province,
      city: result.city,
      district: result.district,
    lng: result.lng,
    lat: result.lat,
    country: result.country ?? null,
    coordSystem: result.coordSystem ?? 'gcj02',
  },
    true,
  )
}

function openInfoWindow(footprint: Footprint) {
  if (!AMap || !map || !infoWindow) return
  clearDraft()
  closeInfoWindow()
  suppressMapClickUntil = Date.now() + 350
  infoWindow.setContent(buildInfoContent(footprint))
  infoWindow.open(map, new AMap.LngLat(footprint.lng, footprint.lat))
  infoWindowMode = 'footprint'
}

function handleMapClick(event: { lnglat?: { getLng: () => number; getLat: () => number } }) {
  if (props.readOnly) {
    closeInfoWindow()
    return
  }
  if (globeMode.value || Date.now() < suppressMapClickUntil) return
  const lnglat = event?.lnglat
  if (!lnglat) {
    closeInfoWindow()
    return
  }
  const lng = Number(lnglat.getLng())
  const lat = Number(lnglat.getLat())
  if (!Number.isFinite(lng) || !Number.isFinite(lat)) return
  startMapDraft(lng, lat)
}

function makeOffsets(): Map<number, [number, number]> {
  const groups = new Map<string, number[]>()
  chinaFootprints.value.forEach((footprint, index) => {
    const key = `${footprint.lng.toFixed(4)},${footprint.lat.toFixed(4)}`
    const group = groups.get(key) ?? []
    group.push(index)
    groups.set(key, group)
  })

  const offsets = new Map<number, [number, number]>()
  for (const indices of groups.values()) {
    if (indices.length <= 1) continue
    const radius = indices.length > 6 ? 14 : 9
    indices.forEach((index, order) => {
      const angle = (Math.PI * 2 * order) / indices.length - Math.PI / 2
      offsets.set(index, [Math.cos(angle) * radius, Math.sin(angle) * radius])
    })
  }
  return offsets
}

function syncMarkerHighlight() {
  if (!AMap || !activeIcon || !normalIcon) return
  for (const [id, marker] of markers) {
    const isActive = id === props.hoveredId
    marker.setIcon(isActive ? activeIcon : normalIcon)
    if (typeof marker.setzIndex === 'function') {
      marker.setzIndex(isActive ? 200 : 100)
    }
    if (typeof marker.setTop === 'function') {
      marker.setTop(isActive)
    }
  }
}

function syncMarkers() {
  if (!AMap || !map || !normalIcon || !activeIcon) return
  clearDraft()
  closeInfoWindow()
  if (markers.size) {
    map.remove([...markers.values()])
    markers.clear()
  }

  const offsets = makeOffsets()
  const newMarkers: any[] = []

  chinaFootprints.value.forEach((footprint, index) => {
    const offset = offsets.get(index)
    const isActive = props.hoveredId === footprint.id
    const marker = new AMap.Marker({
      position: [footprint.lng, footprint.lat],
      icon: isActive ? activeIcon : normalIcon,
      anchor: 'bottom-center',
      offset: new AMap.Pixel(offset?.[0] ?? 0, offset?.[1] ?? 0),
      title: footprintHeading(footprint),
      zIndex: isActive ? 200 : 100,
    })

    marker.on('click', (event: { stopPropagation?: () => void }) => {
      if (typeof event?.stopPropagation === 'function') event.stopPropagation()
      suppressMapClickUntil = Date.now() + 350
      openInfoWindow(footprint)
    })
    marker.on('mouseover', () => {
      emit('hover', footprint.id)
    })
    marker.on('mouseout', () => {
      emit('hover', null)
    })

    markers.set(footprint.id, marker)
    newMarkers.push(marker)
  })

  if (newMarkers.length) {
    map.add(newMarkers)
    if (pendingInitialFit) {
      map.setFitView(newMarkers, true, [70, 60, 70, 60], 8)
      pendingInitialFit = false
    }
  }
  if (
    !globalMapOpen.value &&
    !globeMode.value &&
    !chinaFootprints.value.length &&
    globalFootprints.value.length
  ) {
    globalMapOpen.value = true
  }
}

async function initializeMap() {
  mapStatus.value = 'loading'
  mapError.value = '高德地图加载失败，请稍后重试。'
  clearMapObjects()

  try {
    if (!mapEl.value) throw new Error('地图容器还未准备好。')
    const config = await getAppConfig()
    const jsKeys = config.amap.jsKeys.length
      ? config.amap.jsKeys
      : config.amap.jsKey
        ? [config.amap.jsKey]
        : []
    if (!jsKeys.length) {
      throw new Error('前端还没有配置高德地图 Key，请先配置后重启服务。')
    }

    let lastKeyError: unknown = null
    for (const key of jsKeys) {
      try {
        AMap = await loadAmap(key, config.amap.securityCode)
        break
      } catch (error) {
        lastKeyError = error
        console.warn('[amap] 当前 Key 加载失败，尝试备用 Key。', error)
      }
    }
    if (!AMap) {
      throw lastKeyError instanceof Error
        ? lastKeyError
        : new Error('高德地图加载失败。')
    }
    if (!mapEl.value) throw new Error('地图容器还未准备好。')

    const isNarrow = mapEl.value.clientWidth < 820
    const initialZoom = isNarrow ? 3 : INITIAL_ZOOM
    pendingInitialFit = props.readOnly ? true : isNarrow
    map = new AMap.Map(mapEl.value, {
      viewMode: '2D',
      zoom: initialZoom,
      center: INITIAL_CENTER,
      minZoom: 2,
      maxZoom: 18,
      mapStyle: 'amap://styles/fresh',
      resizeEnable: true,
      dragEnable: true,
      zoomEnable: true,
      doubleClickZoom: true,
      scrollWheel: true,
      keyboardEnable: true,
    })

    normalIcon = new AMap.Icon({
      image: publicAsset('images/map-pin.svg'),
      size: new AMap.Size(40, 52),
      imageSize: new AMap.Size(40, 52),
    })
    activeIcon = new AMap.Icon({
      image: publicAsset('images/map-pin-active.svg'),
      size: new AMap.Size(48, 62),
      imageSize: new AMap.Size(48, 62),
    })
    draftIcon = new AMap.Icon({
      image: publicAsset('images/map-pin-pick.svg'),
      size: new AMap.Size(48, 58),
      imageSize: new AMap.Size(48, 58),
    })

    if (AMap.Scale) map.addControl(new AMap.Scale())

    infoWindow = new AMap.InfoWindow({
      isCustom: true,
      anchor: 'bottom-center',
      offset: new AMap.Pixel(0, -12),
      autoMove: true,
      closeWhenClickMap: false,
    })

    map.on('click', handleMapClick)
    map.on('zoomend', handleZoomEnd)
    if (!wheelListenerAttached) {
      mapEl.value.addEventListener('wheel', handleMapWheel, {
        passive: true,
        capture: true,
      })
      wheelListenerAttached = true
    }
    resizeObserver = new ResizeObserver(() => {
      if (typeof map?.resize === 'function') map.resize()
    })
    resizeObserver.observe(mapEl.value)

    mapStatus.value = 'ready'
    syncMarkers()
    if (!chinaFootprints.value.length && globalFootprints.value.length) {
      globalMapOpen.value = true
    }
    suppressGlobeUntil = Date.now() + 1400
    window.setTimeout(() => {
      void loadCobeScript().catch(() => undefined)
    }, 900)
  } catch (error) {
    console.warn('[amap] 初始化失败', error)
    clearMapObjects()
    mapStatus.value = 'error'
    mapError.value =
      error instanceof Error && error.message.includes('配置高德地图 Key')
        ? error.message
        : '高德地图加载失败，请检查网络后重试。'
  }
}

watch(
  () => props.footprints,
  () => {
    if (mapStatus.value === 'ready') syncMarkers()
  },
  { deep: true },
)

watch(
  () => props.hoveredId,
  () => {
    if (mapStatus.value === 'ready') syncMarkerHighlight()
  },
)

onMounted(() => {
  void initializeMap()
})

onBeforeUnmount(() => {
  clearMapObjects()
})
</script>

<template>
  <div class="map-root">
    <div
      ref="mapEl"
      class="amap-host"
      :aria-label="
        readOnly
          ? '好友分享的足迹地图，可缩放、拖动，点击图钉查看详情'
          : '旅行足迹地图，可缩放、拖动；缩小到全球范围会切换到可拖动的 3D 地球；点击图钉查看详细地址，点击地图可直接添加足迹'
      "
    ></div>

    <Transition name="globe-fade">
      <section
        v-if="mapStatus === 'ready' && !readOnly && globeMode"
        class="globe-layer"
        :class="{ 'is-closing': globeClosing }"
        aria-label="全球足迹地球视图"
        @wheel.prevent="handleGlobeWheel"
        @dblclick="handleGlobeDoubleClick"
      >
        <div class="globe-stage">
          <WorldGlobe
            ref="globeRef"
            :markers="globeMarkers"
            :arcs="globeArcs"
            :initial-flatten="0.82"
            :intro-duration="1000"
            aria-label="可拖动的全球足迹地球，滚轮向上或双击进入地图"
          />
        </div>

        <div class="globe-hud">
          <p class="globe-eyebrow">// World view</p>
          <h2 class="globe-title">
            你的足迹，<br />
            <em>在整个地球上</em>
          </h2>
          <p v-if="footprints.length" class="globe-copy">
            拖动地球旋转视角，滚轮向上、双击或点击右侧按钮回到地图。
          </p>
          <p v-else class="globe-copy">
            地球上还没有亮点。回到地图，钉下第一段旅程吧。
          </p>
          <div v-if="footprints.length" class="globe-facts">
            <span>
              <strong>{{ footprints.length }}</strong>
              段足迹
            </span>
            <span>
              <strong>{{ globeMarkers.length }}</strong>
              个坐标
            </span>
          </div>
        </div>

        <button type="button" class="globe-return-btn" @click="closeGlobe">
          <Icon name="map" class="h-4 w-4" />
          <span>进入地图</span>
        </button>

        <p class="globe-hint">拖动旋转 · 双击或点击「进入地图」</p>
      </section>
    </Transition>

    <button
      v-if="mapStatus === 'ready' && !globeMode && !readOnly"
      type="button"
      class="map-globe-toggle"
      aria-label="切换到全球地球视图"
      @click="openGlobe()"
    >
      <Icon name="globe" class="h-4 w-4" />
      <span>全球视图</span>
    </button>

    <button
      v-if="mapStatus === 'ready' && !globeMode && !globalMapOpen"
      type="button"
      class="map-global-toggle"
      aria-label="打开全球地图"
      title="全球地图（泰国、日本等海外足迹）"
      @click="openGlobalMap"
    >
      <Icon name="globe" class="h-4 w-4" />
      <span>全球地图</span>
    </button>

    <GlobalMap
      v-if="mapStatus === 'ready' && globalMapOpen"
      :footprints="globalFootprints"
      :hovered-id="hoveredId"
      :read-only="readOnly"
      @select="$emit('select', $event)"
      @hover="$emit('hover', $event)"
      @add-place="$emit('addPlace', $event)"
      @globe="handleGlobalMapGlobe"
      @close="closeGlobalMap"
    />

    <div
      v-if="mapStatus === 'ready' && !globeMode"
      class="map-controls"
      aria-label="地图缩放"
    >
      <button
        type="button"
        class="map-control"
        aria-label="放大地图"
        title="放大"
        @click="zoomMap(1)"
      >
        <Icon name="plus" class="h-[18px] w-[18px]" />
      </button>
      <button
        type="button"
        class="map-control"
        aria-label="缩小地图，到全球范围会进入地球视图"
        title="缩小（到最小会进入地球视图）"
        @click="zoomMap(-1)"
      >
        <Icon name="minus" class="h-[18px] w-[18px]" />
      </button>
    </div>

    <div
      v-if="mapStatus === 'ready' && !globeMode && !readOnly"
      ref="searchRootEl"
      class="map-search"
      role="search"
      @keydown.esc="handleSearchEscape"
    >
      <form class="map-search-bar" @submit.prevent="submitMapSearch">
        <button type="submit" class="map-search-submit" aria-label="搜索地点">
          <Icon name="search" class="h-[18px] w-[18px]" />
        </button>
        <input
          ref="searchInputEl"
          v-model="searchQuery"
          type="search"
          class="map-search-input"
          placeholder="搜索地点、景点或地址"
          aria-label="在地图上搜索地点"
          aria-autocomplete="list"
          :aria-expanded="showSearchPanel"
          aria-controls="map-search-results"
          autocomplete="off"
          enterkeyhint="search"
          @focus="openSearchPanel"
          @blur="handleSearchBlur"
          @input="handleSearchInput"
        />
        <span
          v-if="searchLoading"
          class="spinner map-search-spinner"
          aria-hidden="true"
        />
        <button
          v-else-if="searchQuery"
          type="button"
          class="map-search-clear"
          aria-label="清空搜索"
          @mousedown.prevent
          @click="clearMapSearch"
        >
          <Icon name="x" class="h-4 w-4" />
        </button>
      </form>

      <div
        v-if="showSearchPanel"
        id="map-search-results"
        class="map-search-panel"
        role="listbox"
        aria-label="搜索结果"
      >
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
        <p v-else-if="searchLoading" class="map-search-status">
          正在搜索地点…
        </p>
        <p
          v-else-if="searchError"
          class="map-search-status map-search-error"
          role="alert"
        >
          {{ searchError }}
        </p>
        <p
          v-else-if="searchSearched && searchQuery.trim()"
          class="map-search-status"
        >
          没有找到。台湾地区可以试试「台北市」「垦丁国家公园」等完整名称。
        </p>
        <p v-else class="map-search-tip">
          搜索城市、景点或地址；也可以直接点击地图任意位置，都会弹出「添加足迹」。
        </p>
      </div>
    </div>

    <Transition name="fade">
      <div
        v-if="mapStatus === 'loading'"
        class="map-status-card"
        aria-live="polite"
      >
        <span class="spinner" aria-hidden="true" />
        <span>正在展开高德地图…</span>
      </div>
      <div
        v-else-if="mapStatus === 'error'"
        class="map-status-card map-status-error"
        role="alert"
      >
        <Icon name="alert" class="h-5 w-5 shrink-0" />
        <span>{{ mapError }}</span>
        <button type="button" class="text-link" @click="initializeMap">
          重试
        </button>
      </div>
    </Transition>
  </div>
</template>
