<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { publicAsset } from '@/lib/supabase'

type GlobeLocation = [number, number]

interface GlobeMarker {
  location: GlobeLocation
  size?: number
}

interface GlobeArc {
  from: GlobeLocation
  to: GlobeLocation
}

interface CobeGlobe {
  update: (options: {
    width?: number
    height?: number
    phi?: number
    theta?: number
    arcs?: GlobeArc[]
    markers?: Array<{ location: GlobeLocation; size: number }>
  }) => void
  destroy?: () => void
}

const props = withDefaults(
  defineProps<{
    markers?: GlobeMarker[]
    arcs?: GlobeArc[]
    autoRotate?: boolean
    initialPhi?: number
    initialTheta?: number
    ariaLabel?: string
  }>(),
  {
    markers: () => [],
    arcs: () => [],
    autoRotate: true,
    initialPhi: 2.95,
    initialTheta: 0.28,
    ariaLabel: '可拖动的全球足迹地球',
  },
)

const rootEl = ref<HTMLDivElement | null>(null)
const canvasEl = ref<HTMLCanvasElement | null>(null)
const canvasSize = ref(0)
const globeFailed = ref(false)

let globe: CobeGlobe | null = null
let resizeObserver: ResizeObserver | null = null
let resizeTimer: number | undefined
let autoRotateTimer: number | undefined
let animationFrame: number | undefined
let lastFrameTime = 0
let scriptPromise: Promise<void> | null = null
let globeDrag = false
let lastX = 0
let lastY = 0
let phi = props.initialPhi
let theta = props.initialTheta
let autoRotate = true

const cobeMarkers = computed(() =>
  props.markers.map((marker) => ({
    location: marker.location,
    size: marker.size ?? 0.055,
  })),
)

function loadGlobeScript(): Promise<void> {
  if ((window as unknown as { createGlobe?: unknown }).createGlobe) {
    return Promise.resolve()
  }
  if (scriptPromise) return scriptPromise
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = publicAsset('login/cobe.min.js')
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('COBE 地球脚本加载失败'))
    document.head.appendChild(script)
  })
  return scriptPromise
}

function measureGlobe(): number {
  const root = rootEl.value
  if (!root) return 0
  const box = root.getBoundingClientRect()
  if (!box.width || !box.height) return 0
  const size = Math.max(
    240,
    Math.min(box.width * 0.86, box.height * 0.92, 760),
  )
  canvasSize.value = size
  return size
}

function bootGlobe() {
  if (globe || globeFailed.value) return
  const createGlobe = (
    window as unknown as {
      createGlobe?: (canvas: HTMLCanvasElement, options: Record<string, unknown>) => CobeGlobe
    }
  ).createGlobe
  const canvas = canvasEl.value
  if (!createGlobe || !canvas) return
  const size = measureGlobe()
  if (!size) return

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  try {
    globe = createGlobe(canvas, {
      devicePixelRatio: dpr,
      width: size,
      height: size,
      phi,
      theta,
      dark: 0,
      diffuse: 1.25,
      mapSamples: 22000,
      mapBrightness: 5.8,
      baseColor: [0.78, 0.82, 0.88],
      markerColor: [0.16, 0.41, 1],
      glowColor: [1, 1, 1],
      markers: cobeMarkers.value,
      arcs: props.arcs,
      arcColor: [0.2, 0.45, 1],
      arcWidth: 0.5,
      arcHeight: 0.3,
      markerElevation: 0.012,
      opacity: 0.96,
    })
  } catch (error) {
    globeFailed.value = true
    console.warn('[globe] 3D 地球初始化失败', error)
    return
  }

  const tick = (now: number) => {
    if (lastFrameTime && autoRotate && !globeDrag) {
      phi += Math.min(now - lastFrameTime, 64) * 0.00015
    }
    lastFrameTime = now
    globe?.update({ phi, theta })
    animationFrame = window.requestAnimationFrame(tick)
  }
  animationFrame = window.requestAnimationFrame(tick)
}

function startDrag(event: PointerEvent) {
  const canvas = canvasEl.value
  if (!canvas) return
  globeDrag = true
  autoRotate = false
  window.clearTimeout(autoRotateTimer)
  lastX = event.clientX
  lastY = event.clientY
  canvas.setPointerCapture(event.pointerId)
}

function moveDrag(event: PointerEvent) {
  if (!globeDrag) return
  const dx = event.clientX - lastX
  const dy = event.clientY - lastY
  lastX = event.clientX
  lastY = event.clientY
  // 与登录页保持一致：向右拖向右转，向下拖向下转。
  phi += dx * 0.006
  theta = Math.max(-0.55, Math.min(0.85, theta - dy * 0.004))
}

function stopDrag() {
  if (!globeDrag) return
  globeDrag = false
  window.clearTimeout(autoRotateTimer)
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    autoRotateTimer = window.setTimeout(() => {
      autoRotate = props.autoRotate
    }, 1800)
  }
}

function handleResize() {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => {
    const size = measureGlobe()
    if (!size) return
    if (globe) globe.update({ width: size, height: size })
    else if (!globeFailed.value) bootGlobe()
  }, 80)
}

watch(
  () => [props.markers, props.arcs],
  () => {
    globe?.update({ markers: cobeMarkers.value, arcs: props.arcs })
  },
  { deep: true },
)

watch(
  () => props.autoRotate,
  (enabled) => {
    autoRotate =
      enabled && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  },
)

onMounted(async () => {
  autoRotate =
    props.autoRotate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  await nextTick()
  measureGlobe()
  resizeObserver = new ResizeObserver(handleResize)
  if (rootEl.value) resizeObserver.observe(rootEl.value)
  try {
    await loadGlobeScript()
    bootGlobe()
  } catch (error) {
    globeFailed.value = true
    console.warn(error)
  }
})

onBeforeUnmount(() => {
  window.clearTimeout(resizeTimer)
  window.clearTimeout(autoRotateTimer)
  if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame)
  resizeObserver?.disconnect()
  resizeObserver = null
  globe?.destroy?.()
  globe = null
})
</script>

<template>
  <div ref="rootEl" class="world-globe">
    <canvas
      v-if="!globeFailed"
      ref="canvasEl"
      class="world-globe-canvas"
      :style="{ width: `${canvasSize}px`, height: `${canvasSize}px` }"
      role="img"
      :aria-label="ariaLabel"
      @pointerdown="startDrag"
      @pointermove="moveDrag"
      @pointerup="stopDrag"
      @pointercancel="stopDrag"
    ></canvas>

    <div v-else class="world-globe-fallback" role="status">
      <span class="world-globe-fallback-orb" aria-hidden="true"></span>
      <p>3D 地球暂时没有加载出来，可以直接进入地图继续查看。</p>
    </div>
  </div>
</template>

<style scoped>
.world-globe {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  height: 100%;
  min-width: 0;
  min-height: 0;
}

.world-globe::before {
  position: absolute;
  width: min(68%, 520px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(47, 107, 255, 0.14), rgba(47, 107, 255, 0) 68%);
  content: '';
  filter: blur(10px);
  pointer-events: none;
}

.world-globe-canvas {
  position: relative;
  z-index: 1;
  display: block;
  touch-action: none;
  cursor: grab;
  filter: drop-shadow(0 30px 60px rgba(23, 44, 102, 0.14));
  will-change: transform;
  animation: world-globe-in 560ms cubic-bezier(0.2, 0.75, 0.2, 1) both;
}

.world-globe-canvas:active {
  cursor: grabbing;
}

.world-globe-fallback {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 18px;
  width: min(340px, 80%);
  color: #71757e;
  font-size: 12.5px;
  line-height: 1.75;
  text-align: center;
}

.world-globe-fallback p {
  margin: 0;
}

.world-globe-fallback-orb {
  width: 180px;
  height: 180px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 32% 30%, #ffffff 0 9%, transparent 10%),
    radial-gradient(circle at 58% 42%, rgba(47, 107, 255, 0.5) 0 5%, transparent 6%),
    radial-gradient(circle at 42% 66%, rgba(47, 107, 255, 0.26) 0 7%, transparent 8%),
    radial-gradient(circle at 35% 32%, #ffffff, #e9eefb 55%, #dbe4fb 100%);
  box-shadow:
    inset 0 0 0 1px rgba(47, 107, 255, 0.14),
    0 28px 50px -26px rgba(23, 44, 102, 0.42);
}

@keyframes world-globe-in {
  from {
    opacity: 0;
    transform: scale(0.94);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .world-globe-canvas {
    animation: none;
  }
}
</style>
