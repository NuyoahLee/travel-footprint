<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { loadCobeScript } from '@/utils/cobe'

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
    flatten?: number
    arcs?: GlobeArc[]
    markers?: Array<{ location: GlobeLocation; size: number }>
  }) => void
  destroy?: () => void
}

interface FlattenAnimation {
  from: number
  to: number
  startedAt: number
  duration: number
  resolve?: () => void
}

const props = withDefaults(
  defineProps<{
    markers?: GlobeMarker[]
    arcs?: GlobeArc[]
    autoRotate?: boolean
    initialPhi?: number
    initialTheta?: number
    initialFlatten?: number
    introDuration?: number
    ariaLabel?: string
  }>(),
  {
    markers: () => [],
    arcs: () => [],
    autoRotate: true,
    initialPhi: 2.95,
    initialTheta: 0.28,
    initialFlatten: 0,
    introDuration: 900,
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
let globeDrag = false
let lastX = 0
let lastY = 0
let lastPointerTime = 0
let spinPhi = 0
let spinTheta = 0
let inertiaActive = false
let phi = props.initialPhi
let theta = props.initialTheta
let flattenValue = Math.max(0, Math.min(1, props.initialFlatten))
let flattenAnimation: FlattenAnimation | null = null
let autoRotate = true

const cobeMarkers = computed(() =>
  props.markers.map((marker) => ({
    location: marker.location,
    size: marker.size ?? 0.055,
  })),
)

function prefersReducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function clampTheta(value: number): number {
  return Math.max(-0.55, Math.min(0.85, value))
}

function scheduleAutoRotate(delay: number) {
  window.clearTimeout(autoRotateTimer)
  if (prefersReducedMotion()) return
  autoRotateTimer = window.setTimeout(() => {
    autoRotate = props.autoRotate
  }, delay)
}

function animateFlatten(to: number, duration: number): Promise<void> {
  if (!globe) return Promise.resolve()
  if (flattenAnimation?.resolve) flattenAnimation.resolve()
  return new Promise((resolve) => {
    flattenAnimation = {
      from: flattenValue,
      to,
      startedAt: performance.now(),
      duration: Math.max(0, duration),
      resolve,
    }
  })
}

function collapse(duration = 320): Promise<void> {
  autoRotate = false
  inertiaActive = false
  spinPhi = 0
  spinTheta = 0
  window.clearTimeout(autoRotateTimer)
  return animateFlatten(0.82, duration)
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
  if (prefersReducedMotion()) flattenValue = 0

  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  try {
    globe = createGlobe(canvas, {
      devicePixelRatio: dpr,
      width: size,
      height: size,
      phi,
      theta,
      flatten: flattenValue,
      dark: 0,
      diffuse: 1.25,
      mapSamples: 18000,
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

  if (flattenValue > 0 && props.introDuration > 0) {
    flattenAnimation = {
      from: flattenValue,
      to: 0,
      startedAt: performance.now(),
      duration: props.introDuration,
    }
  }

  const tick = (now: number) => {
    const delta = lastFrameTime ? Math.min(now - lastFrameTime, 64) : 16
    lastFrameTime = now

    if (flattenAnimation) {
      const progress = Math.min(
        1,
        (now - flattenAnimation.startedAt) / Math.max(1, flattenAnimation.duration),
      )
      const eased = 1 - Math.pow(1 - progress, 3)
      flattenValue =
        flattenAnimation.from +
        (flattenAnimation.to - flattenAnimation.from) * eased
      if (progress >= 1) {
        flattenValue = flattenAnimation.to
        const finished = flattenAnimation
        flattenAnimation = null
        finished.resolve?.()
      }
    }

    if (!globeDrag) {
      if (inertiaActive) {
        phi += spinPhi * delta
        theta = clampTheta(theta + spinTheta * delta)
        const decay = Math.exp(-delta / 180)
        spinPhi *= decay
        spinTheta *= decay
        if (Math.abs(spinPhi) + Math.abs(spinTheta) < 0.00004) {
          inertiaActive = false
          spinPhi = 0
          spinTheta = 0
          scheduleAutoRotate(700)
        }
      } else if (autoRotate) {
        phi += delta * 0.00015
      }
    }

    globe?.update({ phi, theta, flatten: flattenValue })
    animationFrame = window.requestAnimationFrame(tick)
  }
  animationFrame = window.requestAnimationFrame(tick)
}

function startDrag(event: PointerEvent) {
  const canvas = canvasEl.value
  if (!canvas) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  globeDrag = true
  autoRotate = false
  inertiaActive = false
  spinPhi = 0
  spinTheta = 0
  window.clearTimeout(autoRotateTimer)
  lastX = event.clientX
  lastY = event.clientY
  lastPointerTime = event.timeStamp || performance.now()
  document.body.classList.add('globe-dragging')
  try {
    canvas.setPointerCapture(event.pointerId)
  } catch {
    // 某些浏览器在快速连续操作时会拒绝捕获，拖动仍可继续。
  }
}

function moveDrag(event: PointerEvent) {
  if (!globeDrag) return
  const dx = event.clientX - lastX
  const dy = event.clientY - lastY
  const now = event.timeStamp || performance.now()
  const deltaTime = Math.max(1, now - lastPointerTime)
  lastX = event.clientX
  lastY = event.clientY
  lastPointerTime = now
  // 与登录页保持一致：向右拖向右转，向下拖向下转。
  const deltaPhi = dx * 0.006
  const previousTheta = theta
  phi += deltaPhi
  theta = clampTheta(theta + dy * 0.004)
  spinPhi = spinPhi * 0.72 + (deltaPhi / deltaTime) * 0.28
  spinTheta = spinTheta * 0.72 + ((theta - previousTheta) / deltaTime) * 0.28
}

function stopDrag() {
  document.body.classList.remove('globe-dragging')
  if (!globeDrag) return
  globeDrag = false
  window.clearTimeout(autoRotateTimer)
  if (
    !prefersReducedMotion() &&
    Math.hypot(spinPhi, spinTheta) > 0.00012
  ) {
    inertiaActive = true
    autoRotate = false
  } else {
    inertiaActive = false
    spinPhi = 0
    spinTheta = 0
    scheduleAutoRotate(1800)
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
    autoRotate = enabled && !prefersReducedMotion()
  },
)

onMounted(async () => {
  autoRotate = props.autoRotate && !prefersReducedMotion()
  window.addEventListener('blur', stopDrag)
  await nextTick()
  measureGlobe()
  resizeObserver = new ResizeObserver(handleResize)
  if (rootEl.value) resizeObserver.observe(rootEl.value)
  try {
    await loadCobeScript()
    bootGlobe()
  } catch (error) {
    globeFailed.value = true
    console.warn(error)
  }
})

onBeforeUnmount(() => {
  window.removeEventListener('blur', stopDrag)
  document.body.classList.remove('globe-dragging')
  window.clearTimeout(resizeTimer)
  window.clearTimeout(autoRotateTimer)
  if (animationFrame !== undefined) window.cancelAnimationFrame(animationFrame)
  if (flattenAnimation?.resolve) {
    flattenAnimation.resolve()
    flattenAnimation = null
  }
  resizeObserver?.disconnect()
  resizeObserver = null
  globe?.destroy?.()
  globe = null
})

defineExpose({ collapse })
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
      @lostpointercapture="stopDrag"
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
