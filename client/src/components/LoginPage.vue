<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { ApiError } from '@/api'
import { useAuthStore } from '@/stores/auth'
import { publicAsset } from '@/lib/supabase'

const auth = useAuthStore()
const emit = defineEmits<{ (event: 'authenticated'): void }>()

const mode = ref<'login' | 'register'>('login')
const registerStep = ref<1 | 2>(1)

const loginEmail = ref('')
const loginPassword = ref('')
const remember = ref(true)
const loginEmailError = ref('')
const loginPasswordError = ref('')

const registerEmail = ref('')
const registerCode = ref('')
const registerNickname = ref('')
const registerPassword = ref('')
const registerEmailError = ref('')
const registerCodeError = ref('')
const registerNicknameError = ref('')
const registerPasswordError = ref('')
const codeMessage = ref('')
const cooldown = ref(0)
const sendingCode = ref(false)

const showLoginPassword = ref(false)
const showRegisterPassword = ref(false)
const formError = ref('')
const submitting = ref(false)
const toast = ref('')
let toastTimer: number | undefined
let cooldownTimer: number | undefined
const QQ_EMAIL_PATTERN = /^[^\s@]+@(qq\.com|foxmail\.com)$/i

const globeCanvas = ref<HTMLCanvasElement | null>(null)
const globeWrap = ref<HTMLElement | null>(null)
const globeSize = ref(0)
const globeFailed = ref(false)
let globe: {
  update: (options: {
    width?: number
    height?: number
    phi?: number
    theta?: number
  }) => void
  destroy?: () => void
} | null = null
let globeScriptPromise: Promise<void> | null = null
let resizeTimer: number | undefined
let autoRotateTimer: number | undefined
let globeAnimationFrame: number | undefined
let globeLastTime = 0
let globeDrag = false
let lastX = 0
let lastY = 0
let phi = 3.35
let theta = 0.26
let autoRotate = true
let globeBooted = false

function showToast(text: string) {
  toast.value = text
  window.clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => {
    toast.value = ''
  }, 2600)
}

function resetLoginErrors() {
  loginEmailError.value = ''
  loginPasswordError.value = ''
  formError.value = ''
}

function resetRegisterErrors() {
  registerEmailError.value = ''
  registerCodeError.value = ''
  registerNicknameError.value = ''
  registerPasswordError.value = ''
  formError.value = ''
}

function setMode(next: 'login' | 'register') {
  mode.value = next
  resetLoginErrors()
  resetRegisterErrors()
  if (next === 'login') {
    registerStep.value = 1
  }
}

function startCooldown(seconds = 60) {
  cooldown.value = seconds
  window.clearInterval(cooldownTimer)
  cooldownTimer = window.setInterval(() => {
    cooldown.value -= 1
    if (cooldown.value <= 0) {
      window.clearInterval(cooldownTimer)
      cooldown.value = 0
    }
  }, 1000)
}

function validateQqEmail(value: string) {
  return QQ_EMAIL_PATTERN.test(value.trim())
}

async function sendRegisterCode() {
  resetRegisterErrors()
  const email = registerEmail.value.trim()
  if (!validateQqEmail(email)) {
    registerEmailError.value = '请输入 QQ 邮箱地址（@qq.com 或 @foxmail.com）'
    return
  }
  if (sendingCode.value) return
  sendingCode.value = true
  try {
    await auth.sendRegisterCode(email)
    codeMessage.value = '验证码已发送，请查看 QQ 邮箱。'
    startCooldown(60)
  } catch (error) {
    formError.value =
      error instanceof ApiError ? error.message : '验证码发送失败，请稍后重试。'
  } finally {
    sendingCode.value = false
  }
}

async function verifyRegisterCode() {
  resetRegisterErrors()
  const email = registerEmail.value.trim()
  if (!validateQqEmail(email)) {
    registerEmailError.value = '请输入 QQ 邮箱地址（@qq.com 或 @foxmail.com）'
    return
  }
  if (!/^\d{6}$/.test(registerCode.value.trim())) {
    registerCodeError.value = '请输入 6 位验证码'
    return
  }
  submitting.value = true
  try {
    const result = await auth.verifyRegisterCode(email, registerCode.value.trim())
    if (result.existing) {
      emit('authenticated')
      showToast('登录成功')
      return
    }
    registerStep.value = 2
    registerNickname.value = ''
    registerPassword.value = ''
    formError.value = ''
  } catch (error) {
    formError.value =
      error instanceof ApiError ? error.message : '验证码校验失败，请稍后重试。'
  } finally {
    submitting.value = false
  }
}

async function submitLogin() {
  resetLoginErrors()
  const email = loginEmail.value.trim()
  if (!validateQqEmail(email)) {
    loginEmailError.value = '请输入 QQ 邮箱地址（@qq.com 或 @foxmail.com）'
    return
  }
  if (!loginPassword.value) {
    loginPasswordError.value = '请输入登录密码'
    return
  }
  submitting.value = true
  try {
    await auth.login(email, loginPassword.value, remember.value)
    emit('authenticated')
    showToast('登录成功')
  } catch (error) {
    formError.value =
      error instanceof ApiError ? error.message : '登录失败，请稍后重试。'
  } finally {
    submitting.value = false
  }
}

async function submitRegister() {
  resetRegisterErrors()
  const nickname = registerNickname.value.trim()
  if (!nickname) {
    registerNicknameError.value = '请设置一个昵称'
    return
  }
  if (nickname.length > 30) {
    registerNicknameError.value = '昵称不能超过 30 个字'
    return
  }
  if (!registerPassword.value) {
    registerPasswordError.value = '请设置登录密码'
    return
  }
  if (registerPassword.value.length < 6) {
    registerPasswordError.value = '密码至少 6 位'
    return
  }
  if (registerPassword.value.length > 128) {
    registerPasswordError.value = '密码不能超过 128 个字符'
    return
  }
  submitting.value = true
  try {
    await auth.completeRegistration(nickname, registerPassword.value)
    emit('authenticated')
    showToast('账号创建成功')
  } catch (error) {
    if (error instanceof ApiError && error.message.includes('昵称已经被使用')) {
      registerNicknameError.value = error.message
    } else {
      formError.value =
        error instanceof ApiError ? error.message : '注册失败，请稍后重试。'
    }
  } finally {
    submitting.value = false
  }
}

function loadGlobeScript(): Promise<void> {
  if ((window as unknown as { createGlobe?: unknown }).createGlobe) {
    return Promise.resolve()
  }
  if (globeScriptPromise) return globeScriptPromise
  globeScriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = publicAsset('login/cobe.min.js')
    script.async = true
    script.onload = () => resolve()
    script.onerror = () => reject(new Error('COBE 地球脚本加载失败'))
    document.head.appendChild(script)
  })
  return globeScriptPromise
}

function measureGlobe() {
  const canvas = globeCanvas.value
  const wrap = globeWrap.value
  if (!canvas || !wrap) return 0
  const box = wrap.getBoundingClientRect()
  const size = Math.max(180, Math.min(box.width, box.height))
  globeSize.value = size
  return size
}

function bootGlobe() {
  if (globeBooted) return
  const createGlobe = (
    window as unknown as {
      createGlobe?: (
        canvas: HTMLCanvasElement,
        options: Record<string, unknown>,
      ) => {
        update: (options: {
          width?: number
          height?: number
          phi?: number
          theta?: number
        }) => void
        destroy?: () => void
      }
    }
  ).createGlobe
  const canvas = globeCanvas.value
  if (!createGlobe || !canvas) return
  const size = measureGlobe()
  if (!size) return
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  const cities = [
    { location: [39.9042, 116.4074], size: 0.075 },
    { location: [31.2304, 121.4737], size: 0.07 },
    { location: [30.5728, 104.0668], size: 0.055 },
    { location: [22.3193, 114.1694], size: 0.05 },
    { location: [35.6762, 139.6503], size: 0.07 },
    { location: [1.3521, 103.8198], size: 0.05 },
    { location: [48.8566, 2.3522], size: 0.065 },
    { location: [40.7128, -74.006], size: 0.07 },
    { location: [-33.8688, 151.2093], size: 0.05 },
    { location: [25.2048, 55.2708], size: 0.045 },
    { location: [-1.2921, 36.8219], size: 0.045 },
    { location: [64.1466, -21.9426], size: 0.04 },
  ]
  const arcs = [
    { from: [39.9042, 116.4074], to: [35.6762, 139.6503] },
    { from: [31.2304, 121.4737], to: [48.8566, 2.3522] },
    { from: [30.5728, 104.0668], to: [40.7128, -74.006] },
    { from: [48.8566, 2.3522], to: [40.7128, -74.006] },
    { from: [1.3521, 103.8198], to: [-33.8688, 151.2093] },
  ]
  globe = createGlobe(canvas, {
    devicePixelRatio: dpr,
    width: size,
    height: size,
    phi,
    theta,
    dark: 0,
    diffuse: 1.25,
    mapSamples: 18000,
    mapBrightness: 5.8,
    baseColor: [0.78, 0.82, 0.88],
    markerColor: [0.16, 0.41, 1],
    glowColor: [1, 1, 1],
    markers: cities.map((city) => ({ location: city.location, size: city.size })),
    arcs,
    arcColor: [0.2, 0.45, 1],
    arcWidth: 0.55,
    arcHeight: 0.32,
    markerElevation: 0.012,
    opacity: 0.96,
  })
  globeBooted = true
  const tick = (now: number) => {
    if (globeLastTime && autoRotate && !globeDrag) {
      phi += Math.min(now - globeLastTime, 64) * 0.000192
    }
    globeLastTime = now
    globe?.update({ phi, theta })
    globeAnimationFrame = window.requestAnimationFrame(tick)
  }
  globeAnimationFrame = window.requestAnimationFrame(tick)
}

function startGlobeDrag(event: PointerEvent) {
  const canvas = globeCanvas.value
  if (!canvas) return
  if (event.pointerType === 'mouse' && event.button !== 0) return
  globeDrag = true
  autoRotate = false
  lastX = event.clientX
  lastY = event.clientY
  document.body.classList.add('globe-dragging')
  canvas.setPointerCapture(event.pointerId)
}

function moveGlobe(event: PointerEvent) {
  if (!globeDrag) return
  const dx = event.clientX - lastX
  const dy = event.clientY - lastY
  lastX = event.clientX
  lastY = event.clientY
  // 让地球跟随鼠标方向：向右拖向右转、向下拖向下转。
  phi += dx * 0.006
  theta = Math.max(-0.55, Math.min(0.85, theta + dy * 0.004))
}

function stopGlobeDrag() {
  document.body.classList.remove('globe-dragging')
  globeDrag = false
  window.clearTimeout(autoRotateTimer)
  if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    autoRotateTimer = window.setTimeout(() => {
      autoRotate = true
    }, 1600)
  }
}

function handleResize() {
  window.clearTimeout(resizeTimer)
  resizeTimer = window.setTimeout(() => {
    if (!globe || !globeWrap.value) return
    const size = measureGlobe()
    globe.update({ width: size, height: size })
  }, 120)
}

onMounted(async () => {
  autoRotate = !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  window.addEventListener('blur', stopGlobeDrag)
  await nextTick()
  try {
    await loadGlobeScript()
    bootGlobe()
  } catch (error) {
    globeFailed.value = true
    console.warn(error)
  }
  window.addEventListener('resize', handleResize)
})

onBeforeUnmount(() => {
  window.removeEventListener('blur', stopGlobeDrag)
  document.body.classList.remove('globe-dragging')
  window.clearTimeout(toastTimer)
  window.clearInterval(cooldownTimer)
  window.clearTimeout(resizeTimer)
  window.clearTimeout(autoRotateTimer)
  if (globeAnimationFrame !== undefined) {
    window.cancelAnimationFrame(globeAnimationFrame)
  }
  window.removeEventListener('resize', handleResize)
  globe?.destroy?.()
  globe = null
})
</script>

<template>
  <div class="login-page">
    <aside class="stage">
      <div class="brand fade-up">
        <span class="brand-mark" aria-hidden="true"></span>
        <span>迹忆<small>Travel Atlas</small></span>
      </div>

      <div ref="globeWrap" class="globe-wrap">
        <canvas
          v-if="!globeFailed"
          ref="globeCanvas"
          class="globe-canvas"
          :style="{ width: `${globeSize}px`, height: `${globeSize}px` }"
          aria-label="旋转的全球足迹地图"
          @pointerdown="startGlobeDrag"
          @pointermove="moveGlobe"
          @pointerup="stopGlobeDrag"
          @pointercancel="stopGlobeDrag"
          @lostpointercapture="stopGlobeDrag"
        ></canvas>
      </div>

      <div class="stage-meta fade-up d1">
        <div>
          <p class="eyebrow">// Your footprint, in one place</p>
          <p class="statement">登录后，你去过的城市<em>会一直亮着</em>。</p>
        </div>
        <div class="stats" aria-label="网站功能">
          <div class="stat"><b>1</b><span>张地图</span></div>
          <div class="stat"><b>9</b><span>张照片</span></div>
          <div class="stat"><b>∞</b><span>段足迹</span></div>
        </div>
      </div>
    </aside>

    <main class="panel">
      <div class="card fade-up d1">
        <h1>
          {{ mode === 'login' ? '欢迎回来' : registerStep === 1 ? '创建账号' : '设置昵称和密码' }}
        </h1>
        <p class="sub">
          {{
            mode === 'login'
              ? '登录后，你的足迹和照片会跟着账号一起回来。'
              : registerStep === 1
                ? '用 QQ 邮箱接收验证码，验证通过后设置昵称和登录密码。'
                : '邮箱 ' +
                  registerEmail +
                  ' 已验证，设置一个昵称和登录密码就可以开始了。'
          }}
        </p>

        <div class="tabs" role="tablist" aria-label="登录或注册">
          <button
            class="tab"
            role="tab"
            :aria-selected="mode === 'login'"
            @click="setMode('login')"
          >
            登录
          </button>
          <button
            class="tab"
            role="tab"
            :aria-selected="mode === 'register'"
            @click="setMode('register')"
          >
            注册
          </button>
        </div>

        <form v-if="mode === 'login'" novalidate @submit.prevent="submitLogin">
          <div class="field">
            <label for="login-email">QQ 邮箱</label>
            <div class="input-shell" :class="{ invalid: loginEmailError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <rect x="3" y="5" width="18" height="14" rx="2.5" />
                  <path d="m3.6 7 7.3 5.2a2 2 0 0 0 2.2 0L20.4 7" />
                </svg>
              </span>
              <input
                id="login-email"
                v-model="loginEmail"
                type="email"
                autocomplete="username"
                placeholder="123456@qq.com"
              />
            </div>
            <p v-if="loginEmailError" class="error">{{ loginEmailError }}</p>
          </div>

          <div class="field">
            <label for="login-password">登录密码</label>
            <div class="input-shell" :class="{ invalid: loginPasswordError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <rect x="4.5" y="10" width="15" height="10" rx="2.4" />
                  <path d="M8 10V7.8a4 4 0 0 1 8 0V10" />
                </svg>
              </span>
              <input
                id="login-password"
                v-model="loginPassword"
                :type="showLoginPassword ? 'text' : 'password'"
                autocomplete="current-password"
                placeholder="输入你的登录密码"
              />
              <button
                class="peek"
                type="button"
                :aria-label="showLoginPassword ? '隐藏密码' : '显示密码'"
                @click="showLoginPassword = !showLoginPassword"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
            <p v-if="loginPasswordError" class="error">{{ loginPasswordError }}</p>
          </div>

          <div class="row">
            <label class="check">
              <input v-model="remember" type="checkbox" />
              记住我
            </label>
          </div>

          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>

          <button class="btn btn-primary" type="submit" :disabled="submitting">
            <span v-if="submitting" class="spinner" aria-hidden="true"></span>
            {{ submitting ? '正在登录…' : '登录' }}
          </button>
        </form>

        <form
          v-else-if="registerStep === 1"
          novalidate
          @submit.prevent="verifyRegisterCode"
        >
          <div class="field">
            <label for="register-email">QQ 邮箱</label>
            <div class="input-shell" :class="{ invalid: registerEmailError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <rect x="3" y="5" width="18" height="14" rx="2.5" />
                  <path d="m3.6 7 7.3 5.2a2 2 0 0 0 2.2 0L20.4 7" />
                </svg>
              </span>
              <input
                id="register-email"
                v-model="registerEmail"
                type="email"
                autocomplete="email"
                placeholder="123456@qq.com"
              />
            </div>
            <p v-if="registerEmailError" class="error">{{ registerEmailError }}</p>
          </div>

          <div class="field">
            <label for="register-code">邮箱验证码</label>
            <div class="input-shell code-shell" :class="{ invalid: registerCodeError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <rect x="3" y="5" width="18" height="14" rx="2.5" />
                  <path d="m3.6 7 7.3 5.2a2 2 0 0 0 2.2 0L20.4 7" />
                </svg>
              </span>
              <input
                id="register-code"
                v-model="registerCode"
                type="text"
                inputmode="numeric"
                maxlength="6"
                autocomplete="one-time-code"
                placeholder="6 位验证码"
              />
              <button
                type="button"
                class="send-code"
                :disabled="sendingCode || cooldown > 0"
                @click="sendRegisterCode"
              >
                {{ sendingCode ? '发送中…' : cooldown > 0 ? `${cooldown}s 后重发` : '发送验证码' }}
              </button>
            </div>
            <p v-if="registerCodeError" class="error">{{ registerCodeError }}</p>
            <p v-if="codeMessage" class="dev-hint">{{ codeMessage }}</p>
          </div>

          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>

          <button class="btn btn-primary" type="submit" :disabled="submitting">
            <span v-if="submitting" class="spinner" aria-hidden="true"></span>
            {{ submitting ? '正在验证…' : '验证并继续' }}
          </button>

          <p class="legal-inline">验证码 10 分钟内有效；如果没有收到，请检查垃圾邮件或稍后重发。</p>
        </form>

        <form v-else novalidate @submit.prevent="submitRegister">
          <div class="verified-email">
            <span class="verified-check" aria-hidden="true">✓</span>
            <span>{{ registerEmail }}</span>
          </div>

          <div class="field">
            <label for="register-nickname">昵称</label>
            <div class="input-shell" :class="{ invalid: registerNicknameError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <circle cx="12" cy="8.5" r="3.6" />
                  <path d="M4.8 20a7.4 7.4 0 0 1 14.4 0" />
                </svg>
              </span>
              <input
                id="register-nickname"
                v-model="registerNickname"
                type="text"
                maxlength="30"
                autocomplete="nickname"
                placeholder="怎么称呼你"
              />
            </div>
            <p v-if="registerNicknameError" class="error">{{ registerNicknameError }}</p>
          </div>

          <div class="field">
            <label for="register-password">登录密码</label>
            <div class="input-shell" :class="{ invalid: registerPasswordError }">
              <span class="icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <rect x="4.5" y="10" width="15" height="10" rx="2.4" />
                  <path d="M8 10V7.8a4 4 0 0 1 8 0V10" />
                </svg>
              </span>
              <input
                id="register-password"
                v-model="registerPassword"
                :type="showRegisterPassword ? 'text' : 'password'"
                autocomplete="new-password"
                placeholder="至少 6 位"
              />
              <button
                class="peek"
                type="button"
                :aria-label="showRegisterPassword ? '隐藏密码' : '显示密码'"
                @click="showRegisterPassword = !showRegisterPassword"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6">
                  <path d="M2.5 12S6 5.8 12 5.8 21.5 12 21.5 12 18 18.2 12 18.2 2.5 12 2.5 12Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </button>
            </div>
            <p v-if="registerPasswordError" class="error">{{ registerPasswordError }}</p>
          </div>

          <p v-if="formError" class="form-error" role="alert">{{ formError }}</p>

          <button class="btn btn-primary" type="submit" :disabled="submitting">
            <span v-if="submitting" class="spinner" aria-hidden="true"></span>
            {{ submitting ? '正在创建…' : '创建账号' }}
          </button>

          <button
            class="back-link"
            type="button"
            :disabled="submitting"
            @click="registerStep = 1"
          >
            返回上一步
          </button>
        </form>
      </div>

      <p class="legal">
        登录即表示你同意我们仅使用 QQ 邮箱接收验证码。<br />
        我们不会读取或保存你的 QQ 密码。
      </p>
    </main>

    <div class="login-toast" :class="{ show: toast }" role="status" aria-live="polite">
      {{ toast }}
    </div>
  </div>
</template>

<style scoped>
.login-page {
  --ink: #0b0b0c;
  --ink-2: #3f434b;
  --muted: #71757e;
  --line: #e7e8ec;
  --line-strong: #d8dae1;
  --bg: #ffffff;
  --stage: #f6f7fa;
  --blue: #2f6bff;
  --blue-dark: #1f56e0;
  --blue-soft: rgba(47, 107, 255, 0.1);
  --radius: 14px;
  --font: 'Inter', 'PingFang SC', 'Hiragino Sans GB', 'Microsoft YaHei', system-ui,
    -apple-system, sans-serif;
  --mono: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(0, 0.92fr);
  min-height: 100svh;
  width: 100%;
  color: var(--ink);
  background: var(--bg);
  font-family: var(--font);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

.login-page,
.login-page * {
  box-sizing: border-box;
}

.login-page button {
  font-family: inherit;
}

.login-page a {
  color: inherit;
  text-decoration: none;
}

.stage {
  position: relative;
  overflow: hidden;
  background: radial-gradient(120% 90% at 30% 20%, #ffffff 0%, #f7f8fb 45%, #eef1f7 100%);
  border-right: 1px solid var(--line);
  display: flex;
  flex-direction: column;
  padding: 28px 32px 24px;
  isolation: isolate;
}

.stage::after {
  content: '';
  position: absolute;
  inset: 0;
  background-image: radial-gradient(rgba(11, 11, 12, 0.055) 1px, transparent 1px);
  background-size: 22px 22px;
  mask-image: radial-gradient(120% 80% at 40% 45%, #000 25%, transparent 78%);
  -webkit-mask-image: radial-gradient(120% 80% at 40% 45%, #000 25%, transparent 78%);
  z-index: -1;
  pointer-events: none;
}

.brand {
  display: flex;
  align-items: center;
  gap: 10px;
  font-weight: 600;
  letter-spacing: -0.01em;
  z-index: 2;
}

.brand-mark {
  width: 26px;
  height: 26px;
  border-radius: 50%;
  background:
    radial-gradient(circle at 32% 30%, #6f97ff 0 18%, transparent 19%),
    radial-gradient(circle at 62% 40%, #2f6bff 0 13%, transparent 14%),
    radial-gradient(circle at 46% 64%, #9db6ff 0 16%, transparent 17%),
    radial-gradient(circle at 70% 68%, #2f6bff 0 11%, transparent 12%),
    #eef2ff;
  box-shadow: inset 0 0 0 1px rgba(47, 107, 255, 0.22), 0 6px 16px -8px rgba(47, 107, 255, 0.55);
}

.brand small {
  font-family: var(--mono);
  font-size: 10px;
  letter-spacing: 0.16em;
  color: var(--muted);
  text-transform: uppercase;
  display: block;
  margin-top: 2px;
}

.globe-wrap {
  position: relative;
  flex: 1;
  display: grid;
  place-items: center;
  min-height: 320px;
  margin: 8px 0;
}

.globe-wrap::before {
  content: '';
  position: absolute;
  width: min(78%, 560px);
  aspect-ratio: 1;
  border-radius: 50%;
  background: radial-gradient(circle, rgba(47, 107, 255, 0.14), rgba(47, 107, 255, 0) 68%);
  filter: blur(6px);
  pointer-events: none;
}

.globe-canvas {
  display: block;
  touch-action: none;
  cursor: grab;
  will-change: transform;
  filter: drop-shadow(0 30px 60px rgba(23, 44, 102, 0.12));
}

.globe-canvas:active {
  cursor: grabbing;
}

.stage-meta {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  z-index: 2;
}

.eyebrow {
  font-family: var(--mono);
  font-size: 10.5px;
  letter-spacing: 0.18em;
  text-transform: uppercase;
  color: var(--muted);
  margin: 0 0 8px;
}

.statement {
  margin: 0;
  font-size: clamp(19px, 1.6vw, 23px);
  line-height: 1.4;
  font-weight: 600;
  letter-spacing: -0.015em;
  max-width: 34ch;
  text-wrap: balance;
}

.statement em {
  font-style: normal;
  color: var(--blue);
}

.stats {
  display: flex;
  gap: 22px;
  flex-shrink: 0;
}

.stat b {
  display: block;
  font-family: var(--mono);
  font-size: 16px;
  font-weight: 500;
  letter-spacing: -0.02em;
}

.stat span {
  font-size: 11px;
  color: var(--muted);
}

.panel {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  padding: 48px 40px;
  gap: 22px;
}

.card {
  width: 100%;
  max-width: 392px;
}

.card h1 {
  margin: 0 0 6px;
  font-size: 26px;
  line-height: 1.25;
  letter-spacing: -0.03em;
  font-weight: 600;
}

.card .sub {
  margin: 0 0 26px;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--muted);
}

.tabs {
  position: relative;
  display: flex;
  gap: 26px;
  border-bottom: 1px solid var(--line);
  margin-bottom: 24px;
}

.tab {
  appearance: none;
  border: 0;
  background: none;
  padding: 0 0 12px;
  font-size: 14px;
  font-weight: 500;
  color: var(--muted);
  cursor: pointer;
  position: relative;
  transition: color 0.18s ease;
}

.tab:hover {
  color: var(--ink-2);
}

.tab[aria-selected='true'] {
  color: var(--ink);
}

.tab[aria-selected='true']::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: -1px;
  height: 2px;
  background: var(--blue);
  border-radius: 2px;
}

.field {
  margin-bottom: 14px;
}

.field label {
  display: block;
  font-size: 12.5px;
  font-weight: 500;
  color: var(--ink-2);
  margin-bottom: 7px;
}

.input-shell {
  position: relative;
  display: flex;
  align-items: center;
  border: 1px solid var(--line-strong);
  background: #fcfcfd;
  border-radius: 12px;
  transition: border-color 0.16s ease, box-shadow 0.16s ease, background 0.16s ease;
}

.input-shell:focus-within {
  background: #fff;
  border-color: var(--blue);
  box-shadow: 0 0 0 4px var(--blue-soft);
}

.input-shell.invalid {
  border-color: #e5484d;
  box-shadow: 0 0 0 4px rgba(229, 72, 77, 0.1);
}

.input-shell input {
  flex: 1;
  min-width: 0;
  border: 0;
  outline: 0;
  background: transparent;
  padding: 13px 14px;
  font-size: 14px;
  color: var(--ink);
  font-family: inherit;
}

.input-shell input::placeholder {
  color: #a3a7b0;
}

.input-shell .icon {
  display: grid;
  place-items: center;
  padding-left: 12px;
  color: #9aa0aa;
}

.input-shell .icon svg {
  width: 16px;
  height: 16px;
  display: block;
}

.peek {
  border: 0;
  background: none;
  padding: 0 12px;
  height: 44px;
  color: #9aa0aa;
  cursor: pointer;
  display: grid;
  place-items: center;
  border-radius: 0 10px 10px 0;
}

.peek:hover {
  color: var(--ink-2);
}

.peek svg {
  width: 17px;
  height: 17px;
}

.error {
  font-size: 12px;
  color: #d33a3f;
  margin: 6px 0 0;
}

.form-error {
  margin: 0 0 14px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #fff1f1;
  color: #c7353a;
  font-size: 12.5px;
  line-height: 1.5;
}

.row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin: 4px 0 20px;
  font-size: 12.5px;
}

.check {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--ink-2);
  cursor: pointer;
  user-select: none;
}

.check input {
  appearance: none;
  width: 15px;
  height: 15px;
  border: 1px solid var(--line-strong);
  border-radius: 4px;
  background: #fff;
  display: grid;
  place-items: center;
  margin: 0;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}

.check input:checked {
  background: var(--blue);
  border-color: var(--blue);
}

.check input:checked::after {
  content: '';
  width: 8px;
  height: 4px;
  border-left: 1.6px solid #fff;
  border-bottom: 1.6px solid #fff;
  transform: rotate(-45deg) translate(0, -1px);
}

.btn {
  width: 100%;
  height: 46px;
  border: 0;
  border-radius: 12px;
  font-size: 14px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  transition: transform 0.12s ease, background 0.16s ease, box-shadow 0.16s ease, opacity 0.16s ease;
}

.btn:active {
  transform: translateY(1px);
}

.login-page .btn.btn-primary {
  background: var(--blue);
  color: #fff;
  box-shadow: 0 12px 24px -14px rgba(47, 107, 255, 0.9);
}

.login-page .btn.btn-primary:hover:not(:disabled) {
  background: var(--blue-dark);
  box-shadow: 0 12px 24px -14px rgba(47, 107, 255, 0.9);
}

.login-page .btn.btn-primary[disabled] {
  opacity: 0.75;
  cursor: progress;
}

.spinner {
  width: 15px;
  height: 15px;
  border-radius: 50%;
  border: 2px solid rgba(255, 255, 255, 0.35);
  border-top-color: #fff;
  animation: spin 0.7s linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}

.send-code {
  flex-shrink: 0;
  border: 0;
  background: none;
  color: var(--blue);
  font-size: 12.5px;
  font-weight: 600;
  cursor: pointer;
  padding: 0 12px;
  height: 44px;
  white-space: nowrap;
}

.send-code:hover:not(:disabled) {
  color: var(--blue-dark);
}

.send-code:disabled {
  color: #9aa0aa;
  cursor: default;
}

.dev-hint {
  margin: 6px 0 0;
  font-size: 11.5px;
  color: #5f79b9;
}

.legal-inline {
  margin: 14px 0 0;
  font-size: 11.5px;
  line-height: 1.6;
  color: #9aa0aa;
}

.verified-email {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 0 0 16px;
  padding: 10px 12px;
  border-radius: 10px;
  background: #f4f7ff;
  color: var(--ink-2);
  font-size: 12.5px;
}

.verified-check {
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--blue);
  color: #fff;
  font-size: 11px;
  flex-shrink: 0;
}

.back-link {
  display: block;
  margin: 16px auto 0;
  border: 0;
  background: none;
  color: var(--muted);
  font-size: 12.5px;
  cursor: pointer;
  padding: 4px 8px;
}

.back-link:hover {
  color: var(--ink-2);
}

.legal {
  max-width: 392px;
  margin: 0;
  font-size: 11.5px;
  line-height: 1.7;
  color: #9aa0aa;
  text-align: center;
}

.login-toast {
  position: fixed;
  left: 50%;
  bottom: 28px;
  transform: translate(-50%, 16px);
  background: #0b0b0c;
  color: #fff;
  font-size: 13px;
  padding: 11px 18px;
  border-radius: 999px;
  box-shadow: 0 18px 40px -18px rgba(0, 0, 0, 0.6);
  opacity: 0;
  pointer-events: none;
  transition: opacity 0.22s ease, transform 0.22s ease;
  z-index: 50;
}

.login-toast.show {
  opacity: 1;
  transform: translate(-50%, 0);
}

.fade-up {
  animation: fadeUp 0.6s cubic-bezier(0.22, 0.61, 0.36, 1) both;
}

.fade-up.d1 {
  animation-delay: 0.06s;
}

@keyframes fadeUp {
  from {
    opacity: 0;
    transform: translateY(10px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

@media (max-width: 980px) {
  .login-page {
    grid-template-columns: 1fr;
  }

  .stage {
    border-right: 0;
    border-bottom: 1px solid var(--line);
    padding: 20px 20px 16px;
    min-height: 0;
  }

  .globe-wrap {
    min-height: 0;
    height: min(46vw, 260px);
    margin: 2px 0 6px;
  }

  .statement {
    font-size: 16px;
    max-width: 26ch;
  }

  .stats {
    gap: 16px;
  }

  .stat b {
    font-size: 14px;
  }

  .panel {
    padding: 32px 22px 40px;
  }
}

@media (max-width: 520px) {
  .stage {
    padding: 16px 16px 14px;
  }

  .globe-wrap {
    height: 200px;
  }

  .stage-meta {
    align-items: flex-start;
  }

  .stats {
    display: none;
  }

  .card h1 {
    font-size: 23px;
  }

  .panel {
    padding: 26px 18px 36px;
    gap: 18px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .login-page * {
    animation-duration: 0.001ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.001ms !important;
  }
}
</style>
