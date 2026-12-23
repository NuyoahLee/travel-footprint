<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError, getFootprintViewerIds, listFriendships } from '@/api'
import { useAuthStore } from '@/stores/auth'
import type { FootprintAccessMode, FriendProfile } from '@/types'
import Icon from './Icon.vue'
import { prepareImageForUpload } from '@/utils/image'

const QQ_EMAIL_PATTERN = /^[^\s@]+@(qq\.com|foxmail\.com)$/i

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
}>()

const auth = useAuthStore()
const dialogEl = ref<HTMLDialogElement | null>(null)
const avatarInput = ref<HTMLInputElement | null>(null)

const avatarBusy = ref(false)
const avatarError = ref('')
const avatarMessage = ref('')

const accessMode = ref<FootprintAccessMode>('all_friends')
const viewerIds = ref<string[]>([])
const friends = ref<FriendProfile[]>([])
const accessLoading = ref(false)
const accessBusy = ref(false)
const accessError = ref('')
const accessMessage = ref('')

const currentPassword = ref('')
const newPassword = ref('')
const confirmPassword = ref('')
const passwordBusy = ref(false)
const passwordError = ref('')
const passwordMessage = ref('')

const newEmail = ref('')
const emailCode = ref('')
const emailChangeSent = ref(false)
const pendingEmail = ref('')
const emailBusy = ref(false)
const emailError = ref('')
const emailMessage = ref('')

const avatarInitial = computed(() => auth.user?.nickname.trim().slice(0, 1) || '迹')

function resetState() {
  avatarError.value = ''
  avatarMessage.value = ''
  accessMode.value = auth.user?.footprintAccess ?? 'all_friends'
  viewerIds.value = []
  friends.value = []
  accessError.value = ''
  accessMessage.value = ''
  currentPassword.value = ''
  newPassword.value = ''
  confirmPassword.value = ''
  passwordError.value = ''
  passwordMessage.value = ''
  newEmail.value = ''
  emailCode.value = ''
  emailChangeSent.value = false
  pendingEmail.value = ''
  emailError.value = ''
  emailMessage.value = ''
}

function requestClose() {
  emit('close')
}

function handleCancel() {
  requestClose()
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogEl.value) requestClose()
}

async function loadAccessData() {
  accessLoading.value = true
  accessError.value = ''
  try {
    const [relationships, ids] = await Promise.all([
      listFriendships(),
      getFootprintViewerIds(),
    ])
    friends.value = relationships
      .filter((relationship) => relationship.direction === 'accepted')
      .map((relationship) => ({
        id: relationship.otherId,
        nickname: relationship.otherNickname,
      }))
    const friendIds = new Set(friends.value.map((friend) => friend.id))
    viewerIds.value = ids.filter((id) => friendIds.has(id))
  } catch (error) {
    accessError.value =
      error instanceof ApiError ? error.message : '读取足迹访问设置失败，请稍后重试。'
  } finally {
    accessLoading.value = false
  }
}

async function saveAccess() {
  accessBusy.value = true
  accessError.value = ''
  accessMessage.value = ''
  try {
    await auth.updateFootprintAccess(
      accessMode.value,
      accessMode.value === 'selected_friends' ? viewerIds.value : [],
    )
    if (accessMode.value !== 'selected_friends') viewerIds.value = []
    accessMessage.value = '足迹访问范围已经保存。'
  } catch (error) {
    accessError.value =
      error instanceof ApiError ? error.message : '保存失败，请稍后再试。'
  } finally {
    accessBusy.value = false
  }
}

function chooseAvatar() {
  if (!avatarBusy.value) avatarInput.value?.click()
}

async function handleAvatarChange(event: Event) {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file || avatarBusy.value) return
  avatarBusy.value = true
  avatarError.value = ''
  avatarMessage.value = ''
  try {
    const prepared = await prepareImageForUpload(file)
    await auth.updateAvatar(prepared)
    avatarMessage.value = '头像已经更新。'
  } catch (error) {
    avatarError.value =
      error instanceof ApiError || error instanceof Error
        ? error.message
        : '头像上传失败，请稍后再试。'
  } finally {
    avatarBusy.value = false
  }
}

async function submitPassword() {
  passwordError.value = ''
  passwordMessage.value = ''
  if (!currentPassword.value) {
    passwordError.value = '请输入当前密码。'
    return
  }
  if (newPassword.value.length < 6) {
    passwordError.value = '新密码至少需要 6 位。'
    return
  }
  if (newPassword.value.length > 128) {
    passwordError.value = '新密码不能超过 128 个字符。'
    return
  }
  if (newPassword.value !== confirmPassword.value) {
    passwordError.value = '两次输入的新密码不一致。'
    return
  }
  if (newPassword.value === currentPassword.value) {
    passwordError.value = '新密码不能和当前密码相同。'
    return
  }
  passwordBusy.value = true
  try {
    await auth.changePassword(currentPassword.value, newPassword.value)
    currentPassword.value = ''
    newPassword.value = ''
    confirmPassword.value = ''
    passwordMessage.value = '密码已经修改，下次登录请使用新密码。'
  } catch (error) {
    passwordError.value =
      error instanceof ApiError ? error.message : '修改密码失败，请稍后再试。'
  } finally {
    passwordBusy.value = false
  }
}

function validateNewEmail(): string | null {
  const email = newEmail.value.trim()
  if (!QQ_EMAIL_PATTERN.test(email)) {
    emailError.value = '请输入 QQ 邮箱地址（@qq.com 或 @foxmail.com）'
    return null
  }
  if (email.toLowerCase() === (auth.user?.email ?? '').toLowerCase()) {
    emailError.value = '新邮箱不能和当前邮箱相同。'
    return null
  }
  return email
}

async function sendEmailChange() {
  emailError.value = ''
  emailMessage.value = ''
  const email = validateNewEmail()
  if (!email) return
  emailBusy.value = true
  try {
    await auth.sendEmailChange(email)
    pendingEmail.value = email
    emailChangeSent.value = true
    emailMessage.value = `确认邮件已发送到 ${email}。请点击邮件里的确认链接完成换绑；如果邮件里包含 6 位验证码，也可以在下方输入。`
  } catch (error) {
    emailError.value =
      error instanceof ApiError ? error.message : '发送换绑邮件失败，请稍后再试。'
  } finally {
    emailBusy.value = false
  }
}

async function verifyEmailChange() {
  emailError.value = ''
  if (!pendingEmail.value) {
    emailError.value = '请先发送换绑确认邮件。'
    return
  }
  if (!/^\d{6}$/.test(emailCode.value.trim())) {
    emailError.value = '请输入邮件中的 6 位验证码。'
    return
  }
  emailBusy.value = true
  try {
    await auth.verifyEmailChange(pendingEmail.value, emailCode.value.trim())
    emailMessage.value = `邮箱已经换绑为 ${pendingEmail.value}，下次登录请使用新邮箱。`
    emailChangeSent.value = false
    pendingEmail.value = ''
    newEmail.value = ''
    emailCode.value = ''
  } catch (error) {
    emailError.value =
      error instanceof ApiError ? error.message : '验证失败，请稍后再试。'
  } finally {
    emailBusy.value = false
  }
}

async function refreshEmailStatus() {
  emailError.value = ''
  emailBusy.value = true
  try {
    const user = await auth.refreshProfile()
    if (user && pendingEmail.value && user.email.toLowerCase() === pendingEmail.value.toLowerCase()) {
      emailMessage.value = `邮箱已经换绑为 ${user.email}。`
      emailChangeSent.value = false
      pendingEmail.value = ''
      newEmail.value = ''
      emailCode.value = ''
    } else {
      emailMessage.value = '还没有检测到邮箱变更，请先点击确认邮件里的链接。'
    }
  } catch (error) {
    emailError.value =
      error instanceof ApiError ? error.message : '刷新账号信息失败，请稍后再试。'
  } finally {
    emailBusy.value = false
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      resetState()
      await nextTick()
      if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
      void loadAccessData()
    } else if (dialogEl.value?.open) {
      dialogEl.value.close()
    }
  },
)

onMounted(() => {
  if (!props.open) return
  resetState()
  void nextTick().then(() => {
    if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
    void loadAccessData()
  })
})

onBeforeUnmount(() => {
  if (dialogEl.value?.open) dialogEl.value.close()
})
</script>

<template>
  <dialog
    ref="dialogEl"
    class="modal-dialog"
    aria-labelledby="account-dialog-title"
    @cancel.prevent="handleCancel"
    @click="onBackdropClick"
  >
    <div v-if="auth.user" class="modal-card account-card">
      <header class="modal-head">
        <div class="min-w-0">
          <p class="modal-eyebrow">Account Settings</p>
          <h2 id="account-dialog-title" class="modal-title">账号设置</h2>
          <p class="modal-subtitle">管理头像、足迹可见范围、登录密码和 QQ 邮箱。</p>
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭账号设置"
          @click="requestClose"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </header>

      <div class="modal-body account-body">
        <section class="account-profile">
          <button
            type="button"
            class="account-avatar"
            :disabled="avatarBusy"
            aria-label="更换头像"
            title="更换头像"
            @click="chooseAvatar"
          >
            <img
              v-if="auth.user.avatarUrl"
              :src="auth.user.avatarUrl"
              alt=""
              class="account-avatar-img"
            />
            <span v-else class="account-avatar-fallback">{{ avatarInitial }}</span>
            <span class="account-avatar-badge">{{ avatarBusy ? '…' : '改' }}</span>
          </button>
          <input
            ref="avatarInput"
            class="sr-only"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/avif"
            tabindex="-1"
            @change="handleAvatarChange"
          />
          <div class="account-profile-copy">
            <strong>{{ auth.user.nickname }}</strong>
            <span>{{ auth.user.email }}</span>
            <button type="button" class="text-link account-avatar-link" @click="chooseAvatar">
              {{ avatarBusy ? '正在上传头像…' : '更换头像' }}
            </button>
          </div>
        </section>
        <p v-if="avatarError" class="field-error" role="alert">{{ avatarError }}</p>
        <p v-if="avatarMessage" class="account-message" role="status">{{ avatarMessage }}</p>

        <section class="account-section">
          <div class="account-section-head">
            <div>
              <h3 class="section-title">谁可以看我的足迹</h3>
              <p class="section-desc">
                这是账号整体的访问范围；单段足迹仍需设置为「好友可见」才会展示。
              </p>
            </div>
          </div>

          <div class="account-access-options">
            <label class="account-access-option" :class="{ 'is-selected': accessMode === 'all_friends' }">
              <input v-model="accessMode" class="sr-only" type="radio" name="footprint-access" value="all_friends" />
              <span class="visibility-radio" aria-hidden="true"></span>
              <span class="visibility-copy">
                <strong>全部好友可见</strong>
                <small>所有通过好友申请的人都可以看到你设为「好友可见」的足迹</small>
              </span>
            </label>
            <label class="account-access-option" :class="{ 'is-selected': accessMode === 'selected_friends' }">
              <input v-model="accessMode" class="sr-only" type="radio" name="footprint-access" value="selected_friends" />
              <span class="visibility-radio" aria-hidden="true"></span>
              <span class="visibility-copy">
                <strong>部分好友可见</strong>
                <small>只有下面勾选的好友可以看到你设置为「好友可见」的足迹</small>
              </span>
            </label>
            <label class="account-access-option" :class="{ 'is-selected': accessMode === 'private' }">
              <input v-model="accessMode" class="sr-only" type="radio" name="footprint-access" value="private" />
              <span class="visibility-radio" aria-hidden="true"></span>
              <span class="visibility-copy">
                <strong>仅自己可见</strong>
                <small>好友完全看不到你的足迹，即使单段足迹设置了「好友可见」</small>
              </span>
            </label>
          </div>

          <div v-if="accessMode === 'selected_friends'" class="account-viewer-picker">
            <p v-if="accessLoading" class="account-loading">正在读取好友列表…</p>
            <p v-else-if="!friends.length" class="account-loading">
              还没有通过验证的好友，暂时无法选择部分可见。
            </p>
            <template v-else>
              <p class="account-viewer-hint">勾选可以看到你足迹的好友：</p>
              <div class="account-viewer-list">
                <label
                  v-for="friend in friends"
                  :key="friend.id"
                  class="account-viewer-item"
                  :class="{ 'is-selected': viewerIds.includes(friend.id) }"
                >
                  <input v-model="viewerIds" class="sr-only" type="checkbox" :value="friend.id" />
                  <span class="friend-initial">{{ friend.nickname.trim().slice(0, 1) || '?' }}</span>
                  <span class="account-viewer-name">{{ friend.nickname }}</span>
                  <Icon name="check" class="h-4 w-4 account-viewer-check" />
                </label>
              </div>
            </template>
          </div>

          <p v-if="accessError" class="field-error" role="alert">{{ accessError }}</p>
          <p v-if="accessMessage" class="account-message" role="status">{{ accessMessage }}</p>
          <button
            type="button"
            class="btn-primary account-save-button"
            :disabled="accessBusy || accessLoading"
            @click="saveAccess"
          >
            <span v-if="accessBusy" class="spinner spinner-light" aria-hidden="true" />
            {{ accessBusy ? '正在保存…' : '保存可见范围' }}
          </button>
        </section>

        <section class="account-section">
          <div class="account-section-head">
            <div>
              <h3 class="section-title">修改密码</h3>
              <p class="section-desc">需要先验证当前密码；新密码至少 6 位。</p>
            </div>
          </div>
          <form class="account-form" novalidate @submit.prevent="submitPassword">
            <input
              v-model="currentPassword"
              class="text-field"
              type="password"
              autocomplete="current-password"
              placeholder="当前密码"
              aria-label="当前密码"
            />
            <input
              v-model="newPassword"
              class="text-field"
              type="password"
              autocomplete="new-password"
              placeholder="新密码（至少 6 位）"
              aria-label="新密码"
            />
            <input
              v-model="confirmPassword"
              class="text-field"
              type="password"
              autocomplete="new-password"
              placeholder="再次输入新密码"
              aria-label="确认新密码"
            />
            <p v-if="passwordError" class="field-error" role="alert">{{ passwordError }}</p>
            <p v-if="passwordMessage" class="account-message" role="status">{{ passwordMessage }}</p>
            <button type="submit" class="btn-secondary account-form-button" :disabled="passwordBusy">
              {{ passwordBusy ? '正在修改…' : '修改密码' }}
            </button>
          </form>
        </section>

        <section class="account-section">
          <div class="account-section-head">
            <div>
              <h3 class="section-title">换绑 QQ 邮箱</h3>
              <p class="section-desc">
                当前邮箱：{{ auth.user.email }}。系统会向新邮箱发送确认信息。
              </p>
            </div>
          </div>
          <form class="account-form" novalidate @submit.prevent="sendEmailChange">
            <input
              v-model="newEmail"
              class="text-field"
              type="email"
              autocomplete="email"
              placeholder="输入新的 QQ 邮箱"
              aria-label="新的 QQ 邮箱"
            />
            <button type="submit" class="btn-secondary account-form-button" :disabled="emailBusy">
              {{ emailBusy ? '正在发送…' : emailChangeSent ? '重新发送确认邮件' : '发送换绑确认邮件' }}
            </button>
          </form>

          <template v-if="emailChangeSent">
            <div class="account-email-confirm">
              <p>
                已向 <strong>{{ pendingEmail }}</strong> 发送确认信息。请点击邮件里的确认链接完成换绑；如果邮件里包含 6 位验证码，也可以输入验证码。
              </p>
              <div class="account-email-code">
                <input
                  v-model="emailCode"
                  class="text-field"
                  type="text"
                  inputmode="numeric"
                  maxlength="6"
                  autocomplete="one-time-code"
                  placeholder="输入 6 位验证码"
                  aria-label="新邮箱验证码"
                />
                <button type="button" class="btn-secondary" :disabled="emailBusy" @click="verifyEmailChange">
                  {{ emailBusy ? '验证中…' : '验证并换绑' }}
                </button>
              </div>
              <button type="button" class="text-link" :disabled="emailBusy" @click="refreshEmailStatus">
                我已经点击确认链接，刷新账号状态
              </button>
            </div>
          </template>
          <p v-if="emailError" class="field-error" role="alert">{{ emailError }}</p>
          <p v-if="emailMessage" class="account-message" role="status">{{ emailMessage }}</p>
        </section>
      </div>
    </div>
  </dialog>
</template>
