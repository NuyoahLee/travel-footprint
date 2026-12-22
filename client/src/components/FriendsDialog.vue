<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import {
  ApiError,
  acceptFriendRequest,
  listFriendships,
  removeFriendship,
  searchProfiles,
  sendFriendRequest,
} from '@/api'
import type { FriendProfile, FriendRelationship } from '@/types'
import Icon from './Icon.vue'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'openProfile', friend: FriendProfile): void
}>()

const dialogEl = ref<HTMLDialogElement | null>(null)
const searchInputEl = ref<HTMLInputElement | null>(null)
const query = ref('')
const searching = ref(false)
const searchError = ref('')
const searchDone = ref(false)
const searchResults = ref<FriendProfile[]>([])
const relationships = ref<FriendRelationship[]>([])
const loading = ref(false)
const relationshipsError = ref('')
const activeTab = ref<'friends' | 'requests'>('friends')
const busyId = ref<string | null>(null)
const notice = ref('')
const noticeKind = ref<'success' | 'error'>('success')

let searchTimer: number | undefined
let searchSequence = 0
let noticeTimer: number | undefined

const friends = computed(() =>
  relationships.value.filter((relationship) => relationship.direction === 'accepted'),
)
const incomingRequests = computed(() =>
  relationships.value.filter((relationship) => relationship.direction === 'incoming'),
)
const outgoingRequests = computed(() =>
  relationships.value.filter((relationship) => relationship.direction === 'outgoing'),
)
const requestCount = computed(
  () => incomingRequests.value.length + outgoingRequests.value.length,
)
const relationshipsByOtherId = computed(
  () => new Map(relationships.value.map((relationship) => [relationship.otherId, relationship])),
)
const searchMode = computed(() => query.value.trim().length > 0)

function initialOf(name: string): string {
  return name.trim().slice(0, 1) || '?'
}

function relationshipFor(userId: string): FriendRelationship | undefined {
  return relationshipsByOtherId.value.get(userId)
}

function setNotice(message: string, kind: 'success' | 'error' = 'success') {
  window.clearTimeout(noticeTimer)
  notice.value = message
  noticeKind.value = kind
  noticeTimer = window.setTimeout(() => {
    notice.value = ''
  }, 3200)
}

function clearSearch() {
  window.clearTimeout(searchTimer)
  searchSequence += 1
  query.value = ''
  searching.value = false
  searchError.value = ''
  searchDone.value = false
  searchResults.value = []
}

function resetDialog() {
  clearSearch()
  notice.value = ''
  activeTab.value = 'friends'
  busyId.value = null
  relationshipsError.value = ''
}

function requestClose() {
  if (busyId.value) return
  emit('close')
}

function handleCancel() {
  requestClose()
}

function onBackdropClick(event: MouseEvent) {
  if (event.target === dialogEl.value) requestClose()
}

async function loadRelationships() {
  loading.value = true
  relationshipsError.value = ''
  try {
    relationships.value = await listFriendships()
  } catch (error) {
    relationshipsError.value =
      error instanceof ApiError ? error.message : '读取好友列表失败，请稍后再试。'
  } finally {
    loading.value = false
  }
}

async function runSearch() {
  const term = query.value.trim()
  const sequence = ++searchSequence
  if (!term) {
    searching.value = false
    searchDone.value = false
    searchResults.value = []
    return
  }
  searching.value = true
  searchError.value = ''
  searchDone.value = false
  try {
    const results = await searchProfiles(term)
    if (sequence !== searchSequence) return
    searchResults.value = results
    searchDone.value = true
  } catch (error) {
    if (sequence !== searchSequence) return
    searchError.value =
      error instanceof ApiError ? error.message : '搜索失败，请稍后再试。'
    searchDone.value = true
    searchResults.value = []
  } finally {
    if (sequence === searchSequence) searching.value = false
  }
}

function handleQueryInput() {
  window.clearTimeout(searchTimer)
  searchError.value = ''
  const term = query.value.trim()
  if (!term) {
    clearSearch()
    return
  }
  searching.value = true
  searchDone.value = false
  searchTimer = window.setTimeout(() => {
    searchTimer = undefined
    void runSearch()
  }, 320)
}

async function addFriend(user: FriendProfile) {
  if (busyId.value) return
  busyId.value = user.id
  try {
    const result = await sendFriendRequest(user.id)
    await loadRelationships()
    setNotice(result === 'accepted' ? '你们已经成为好友。' : '好友申请已发送。')
  } catch (error) {
    setNotice(
      error instanceof ApiError ? error.message : '发送好友申请失败，请稍后再试。',
      'error',
    )
  } finally {
    busyId.value = null
  }
}

async function acceptRequest(relationship: FriendRelationship) {
  if (busyId.value) return
  busyId.value = relationship.id
  try {
    await acceptFriendRequest(relationship.id)
    await loadRelationships()
    setNotice(`已经和 ${relationship.otherNickname} 成为好友。`)
    if (activeTab.value === 'requests') activeTab.value = 'friends'
  } catch (error) {
    setNotice(
      error instanceof ApiError ? error.message : '同意好友申请失败，请稍后再试。',
      'error',
    )
  } finally {
    busyId.value = null
  }
}

async function removeRelationship(relationship: FriendRelationship, message: string) {
  if (busyId.value) return
  busyId.value = relationship.id
  try {
    await removeFriendship(relationship.id)
    await loadRelationships()
    setNotice(message)
  } catch (error) {
    setNotice(
      error instanceof ApiError ? error.message : '操作失败，请稍后再试。',
      'error',
    )
  } finally {
    busyId.value = null
  }
}

function removeFriend(relationship: FriendRelationship) {
  if (
    window.confirm(
      `确定删除好友「${relationship.otherNickname}」吗？删除后需要重新搜索并申请添加。`,
    )
  ) {
    void removeRelationship(relationship, `已删除好友 ${relationship.otherNickname}。`)
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      resetDialog()
      await nextTick()
      if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
      await nextTick()
      searchInputEl.value?.focus()
      void loadRelationships()
    } else if (dialogEl.value?.open) {
      dialogEl.value.close()
    }
  },
)

onMounted(() => {
  if (!props.open) return
  resetDialog()
  void nextTick().then(async () => {
    if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
    await nextTick()
    searchInputEl.value?.focus()
    void loadRelationships()
  })
})

onBeforeUnmount(() => {
  window.clearTimeout(searchTimer)
  window.clearTimeout(noticeTimer)
  if (dialogEl.value?.open) dialogEl.value.close()
})
</script>

<template>
  <dialog
    ref="dialogEl"
    class="modal-dialog"
    aria-labelledby="friends-dialog-title"
    @cancel.prevent="handleCancel"
    @click="onBackdropClick"
  >
    <div class="modal-card friends-card">
      <header class="modal-head">
        <div class="min-w-0">
          <p class="modal-eyebrow">Travel Companions</p>
          <h2 id="friends-dialog-title" class="modal-title">好友</h2>
          <p class="modal-subtitle">搜索昵称，和同路的人互相点亮足迹。</p>
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭好友窗口"
          :disabled="busyId !== null"
          @click="requestClose"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </header>

      <div class="modal-body friends-body">
        <div class="friends-search">
          <Icon name="search" class="friends-search-icon" />
          <input
            ref="searchInputEl"
            v-model="query"
            class="text-field friends-search-input"
            type="text"
            autocomplete="off"
            maxlength="30"
            placeholder="输入昵称搜索好友"
            aria-label="搜索好友昵称"
            @input="handleQueryInput"
          />
          <button
            v-if="query"
            type="button"
            class="icon-button friends-search-clear"
            aria-label="清空搜索"
            @click="clearSearch"
          >
            <Icon name="x" class="h-4 w-4" />
          </button>
        </div>

        <p
          v-if="notice"
          class="friends-message"
          :class="`is-${noticeKind}`"
          :role="noticeKind === 'error' ? 'alert' : 'status'"
        >
          {{ notice }}
        </p>

        <template v-if="searchMode">
          <p v-if="searching" class="friends-status">正在搜索昵称…</p>
          <p v-else-if="searchError" class="friends-status friends-error" role="alert">
            {{ searchError }}
          </p>
          <template v-else-if="searchDone">
            <div v-if="!searchResults.length" class="friends-empty">
              <span class="friends-empty-icon"><Icon name="users" class="h-5 w-5" /></span>
              <p>没有找到这个昵称</p>
              <span>确认一下对方注册时使用的昵称，再搜索一次。</span>
            </div>
            <ul v-else class="friends-list friend-search-results">
              <li v-for="user in searchResults" :key="user.id" class="friend-row">
                <span class="friend-initial">{{ initialOf(user.nickname) }}</span>
                <span class="friend-row-copy">
                  <strong>{{ user.nickname }}</strong>
                  <small>搜索到的用户</small>
                </span>
                <button
                  v-if="relationshipFor(user.id)?.direction === 'accepted'"
                  type="button"
                  class="friend-action"
                  @click="
                    $emit('openProfile', { id: user.id, nickname: user.nickname })
                  "
                >
                  查看主页
                </button>
                <button
                  v-else-if="relationshipFor(user.id)?.direction === 'outgoing'"
                  type="button"
                  class="friend-action is-muted"
                  disabled
                >
                  已发送申请
                </button>
                <button
                  v-else-if="relationshipFor(user.id)?.direction === 'incoming'"
                  type="button"
                  class="friend-action"
                  :disabled="busyId !== null"
                  @click="acceptRequest(relationshipFor(user.id)!)"
                >
                  <Icon name="check" class="h-3.5 w-3.5" />
                  同意申请
                </button>
                <button
                  v-else
                  type="button"
                  class="friend-action"
                  :disabled="busyId !== null"
                  @click="addFriend(user)"
                >
                  <Icon name="plus" class="h-3.5 w-3.5" />
                  {{ busyId === user.id ? '发送中…' : '添加好友' }}
                </button>
              </li>
            </ul>
          </template>
        </template>

        <template v-else>
          <div class="friends-tabs" role="tablist" aria-label="好友分类">
            <button
              type="button"
              role="tab"
              class="friends-tab"
              :class="{ 'is-active': activeTab === 'friends' }"
              :aria-selected="activeTab === 'friends'"
              @click="activeTab = 'friends'"
            >
              我的好友
              <span class="friends-count">{{ friends.length }}</span>
            </button>
            <button
              type="button"
              role="tab"
              class="friends-tab"
              :class="{ 'is-active': activeTab === 'requests' }"
              :aria-selected="activeTab === 'requests'"
              @click="activeTab = 'requests'"
            >
              好友申请
              <span class="friends-count">{{ requestCount }}</span>
            </button>
          </div>

          <p v-if="relationshipsError" class="friends-status friends-error" role="alert">
            {{ relationshipsError }}
          </p>
          <p v-else-if="loading" class="friends-status">正在读取好友列表…</p>

          <template v-else-if="activeTab === 'friends'">
            <div v-if="!friends.length" class="friends-empty">
              <span class="friends-empty-icon"><Icon name="users" class="h-5 w-5" /></span>
              <p>还没有好友</p>
              <span>在上面的搜索框输入昵称，发送第一个好友申请。</span>
            </div>
            <ul v-else class="friends-list">
              <li v-for="friend in friends" :key="friend.id" class="friend-row">
                <span class="friend-initial">{{ initialOf(friend.otherNickname) }}</span>
                <span class="friend-row-copy">
                  <strong>{{ friend.otherNickname }}</strong>
                  <small>已成为好友</small>
                </span>
                <div class="friend-row-actions">
                  <button
                    type="button"
                    class="friend-action"
                    @click="
                      $emit('openProfile', {
                        id: friend.otherId,
                        nickname: friend.otherNickname,
                      })
                    "
                  >
                    查看主页
                  </button>
                  <button
                    type="button"
                    class="friend-action is-quiet"
                    :disabled="busyId !== null"
                    @click="removeFriend(friend)"
                  >
                    {{ busyId === friend.id ? '处理中…' : '删除好友' }}
                  </button>
                </div>
              </li>
            </ul>
          </template>

          <template v-else>
            <div v-if="!requestCount" class="friends-empty">
              <span class="friends-empty-icon"><Icon name="users" class="h-5 w-5" /></span>
              <p>没有待处理的好友申请</p>
              <span>收到的申请和等待对方同意的申请会显示在这里。</span>
            </div>
            <template v-else>
              <section v-if="incomingRequests.length" class="friends-section">
                <h3 class="friends-section-title">收到的申请</h3>
                <ul class="friends-list">
                  <li
                    v-for="relationship in incomingRequests"
                    :key="relationship.id"
                    class="friend-row"
                  >
                    <span class="friend-initial">
                      {{ initialOf(relationship.otherNickname) }}
                    </span>
                    <span class="friend-row-copy">
                      <strong>{{ relationship.otherNickname }}</strong>
                      <small>想和你成为好友</small>
                    </span>
                    <div class="friend-row-actions">
                      <button
                        type="button"
                        class="friend-action"
                        :disabled="busyId !== null"
                        @click="acceptRequest(relationship)"
                      >
                        <Icon name="check" class="h-3.5 w-3.5" />
                        同意
                      </button>
                      <button
                        type="button"
                        class="friend-action is-quiet"
                        :disabled="busyId !== null"
                        @click="removeRelationship(relationship, '已拒绝好友申请。')"
                      >
                        拒绝
                      </button>
                    </div>
                  </li>
                </ul>
              </section>
              <section v-if="outgoingRequests.length" class="friends-section">
                <h3 class="friends-section-title">等待对方同意</h3>
                <ul class="friends-list">
                  <li
                    v-for="relationship in outgoingRequests"
                    :key="relationship.id"
                    class="friend-row"
                  >
                    <span class="friend-initial">
                      {{ initialOf(relationship.otherNickname) }}
                    </span>
                    <span class="friend-row-copy">
                      <strong>{{ relationship.otherNickname }}</strong>
                      <small>等待对方回应</small>
                    </span>
                    <button
                      type="button"
                      class="friend-action is-quiet"
                      :disabled="busyId !== null"
                      @click="removeRelationship(relationship, '已取消好友申请。')"
                    >
                      取消申请
                    </button>
                  </li>
                </ul>
              </section>
            </template>
          </template>
        </template>
      </div>
    </div>
  </dialog>
</template>
