<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { ApiError, deleteFootprint, updateFootprintVisibility } from '@/api'
import type { Footprint } from '@/types'
import Icon from './Icon.vue'
import { footprintHeading, formatLongDate } from '@/utils/format'

const props = defineProps<{
  open: boolean
  footprint: Footprint | null
  readOnly?: boolean
}>()

const emit = defineEmits<{
  (event: 'close'): void
  (event: 'edit', footprint: Footprint): void
  (event: 'deleted', id: number): void
  (event: 'visibilityUpdated', footprint: Footprint): void
}>()

const dialogEl = ref<HTMLDialogElement | null>(null)
const currentIndex = ref(0)
const confirmingDelete = ref(false)
const deleting = ref(false)
const deleteError = ref('')
const imageFailed = ref(false)
const visibilityBusy = ref(false)
const visibilityError = ref('')

const photos = computed(() => props.footprint?.photos ?? [])
const currentPhoto = computed(() => photos.value[currentIndex.value] ?? null)
const heading = computed(() => (props.footprint ? footprintHeading(props.footprint) : ''))
const dateText = computed(() =>
  props.footprint ? formatLongDate(props.footprint.visitedAt) : '',
)
const locationLine = computed(() => {
  const footprint = props.footprint
  if (!footprint) return ''
  if (footprint.title) return footprint.placeName
  return (
    [footprint.province, footprint.city, footprint.district].filter(Boolean).join(' · ') ||
    footprint.placeName
  )
})
const addressLine = computed(() => props.footprint?.address ?? '')
const friendsVisible = computed(() => props.footprint?.visibility === 'friends')

function resetState() {
  currentIndex.value = 0
  confirmingDelete.value = false
  deleting.value = false
  deleteError.value = ''
  imageFailed.value = false
  visibilityBusy.value = false
  visibilityError.value = ''
}

function requestClose() {
  if (deleting.value || visibilityBusy.value) return
  emit('close')
}

function handleCancel() {
  if (deleting.value || visibilityBusy.value) return
  if (confirmingDelete.value) {
    cancelDelete()
    return
  }
  requestClose()
}

function onBackdropClick(event: MouseEvent) {
  if (event.target !== dialogEl.value || deleting.value || visibilityBusy.value) return
  if (confirmingDelete.value) {
    cancelDelete()
    return
  }
  requestClose()
}

function previousPhoto() {
  if (photos.value.length <= 1) return
  currentIndex.value =
    (currentIndex.value - 1 + photos.value.length) % photos.value.length
}

function nextPhoto() {
  if (photos.value.length <= 1) return
  currentIndex.value = (currentIndex.value + 1) % photos.value.length
}

function selectPhoto(index: number) {
  currentIndex.value = index
}

function startEdit() {
  if (props.footprint) emit('edit', props.footprint)
}

function requestDelete() {
  deleteError.value = ''
  confirmingDelete.value = true
}

function cancelDelete() {
  confirmingDelete.value = false
  deleteError.value = ''
}

async function confirmDelete() {
  if (!props.footprint || deleting.value) return
  deleting.value = true
  deleteError.value = ''
  try {
    await deleteFootprint(props.footprint.id)
    emit('deleted', props.footprint.id)
  } catch (error) {
    deleteError.value =
      error instanceof ApiError ? error.message : '删除失败，请稍后再试。'
  } finally {
    deleting.value = false
  }
}

async function toggleVisibility() {
  if (!props.footprint || props.readOnly || visibilityBusy.value) return
  visibilityBusy.value = true
  visibilityError.value = ''
  try {
    const updated = await updateFootprintVisibility(
      props.footprint.id,
      props.footprint.visibility === 'friends' ? 'private' : 'friends',
    )
    emit('visibilityUpdated', updated)
  } catch (error) {
    visibilityError.value =
      error instanceof ApiError ? error.message : '修改可见范围失败，请稍后再试。'
  } finally {
    visibilityBusy.value = false
  }
}

watch(
  () => props.open,
  async (isOpen) => {
    if (isOpen) {
      resetState()
      await nextTick()
      if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
    } else if (dialogEl.value?.open) {
      dialogEl.value.close()
    }
  },
)

watch(
  () => props.footprint?.id,
  () => {
    resetState()
  },
)

watch(currentIndex, () => {
  imageFailed.value = false
})

watch(photos, (list) => {
  if (currentIndex.value >= list.length) currentIndex.value = 0
})

onMounted(() => {
  if (!props.open) return
  resetState()
  void nextTick().then(() => {
    if (dialogEl.value && !dialogEl.value.open) dialogEl.value.showModal()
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
    aria-labelledby="detail-dialog-title"
    @cancel.prevent="handleCancel"
    @click="onBackdropClick"
    @keydown.left.prevent="previousPhoto"
    @keydown.right.prevent="nextPhoto"
  >
    <div v-if="footprint" class="modal-card detail-card">
      <header class="modal-head detail-head">
        <div class="min-w-0">
          <p class="modal-eyebrow">Travel Memory</p>
          <h2 id="detail-dialog-title" class="modal-title">{{ heading }}</h2>
        </div>
        <button
          type="button"
          class="icon-button"
          aria-label="关闭"
          :disabled="deleting"
          @click="requestClose"
        >
          <Icon name="x" class="h-[18px] w-[18px]" />
        </button>
      </header>

      <div class="modal-body detail-body">
        <div class="detail-layout">
          <div class="detail-media">
            <div class="detail-stage">
              <img
                v-if="currentPhoto && !imageFailed"
                :key="currentPhoto.id"
                :src="currentPhoto.url"
                :alt="heading"
                decoding="async"
                draggable="false"
                @error="imageFailed = true"
              />
              <span v-else class="detail-image-fallback">
                <Icon name="image" class="h-8 w-8" />
              </span>

              <template v-if="photos.length > 1">
                <button
                  type="button"
                  class="detail-arrow detail-arrow-left"
                  aria-label="上一张照片"
                  @click="previousPhoto"
                >
                  <Icon name="chevron-left" class="h-5 w-5" />
                </button>
                <button
                  type="button"
                  class="detail-arrow detail-arrow-right"
                  aria-label="下一张照片"
                  @click="nextPhoto"
                >
                  <Icon name="chevron-right" class="h-5 w-5" />
                </button>
              </template>
            </div>

            <div v-if="photos.length > 1" class="detail-thumbnails">
              <button
                v-for="(photo, index) in photos"
                :key="photo.id"
                type="button"
                class="detail-thumbnail"
                :class="{ 'is-active': index === currentIndex }"
                :aria-label="`查看第 ${index + 1} 张照片`"
                :aria-current="index === currentIndex ? 'true' : undefined"
                @click="selectPhoto(index)"
              >
                <img :src="photo.url" alt="" decoding="async" draggable="false" />
              </button>
            </div>
          </div>

          <aside class="detail-info">
            <div v-if="locationLine" class="detail-location">
              <span class="detail-location-icon" aria-hidden="true">
                <Icon name="pin" class="h-[17px] w-[17px]" />
              </span>
              <div class="min-w-0">
                <p class="detail-place">{{ locationLine }}</p>
                <p v-if="addressLine" class="detail-address">{{ addressLine }}</p>
              </div>
            </div>

            <p v-if="dateText" class="detail-date">
              <Icon name="calendar" class="h-4 w-4" />
              <span>{{ dateText }}</span>
            </p>

            <div v-if="!readOnly" class="detail-visibility">
              <div class="detail-visibility-copy">
                <span>可见范围</span>
                <strong>{{ friendsVisible ? '好友可见' : '仅自己可见' }}</strong>
                <small>
                  {{
                    friendsVisible
                      ? '已通过好友申请的朋友可以在你的主页看到这段足迹和照片'
                      : '目前只有你自己能看到这段足迹和照片'
                  }}
                </small>
              </div>
              <button
                type="button"
                class="visibility-toggle-btn"
                :disabled="visibilityBusy"
                @click="toggleVisibility"
              >
                <Icon name="users" class="h-4 w-4" />
                {{ visibilityBusy ? '保存中…' : friendsVisible ? '设为仅自己可见' : '设为好友可见' }}
              </button>
            </div>
            <p v-if="visibilityError" class="field-error" role="alert">
              {{ visibilityError }}
            </p>

            <div class="detail-note-wrap">
              <template v-if="footprint.note">
                <h3 class="detail-note-title">沿途的话</h3>
                <p class="detail-note">{{ footprint.note }}</p>
              </template>
              <p v-else class="detail-note-empty">
                这段旅程没有留下文字，但照片记得。
              </p>
            </div>
          </aside>
        </div>
      </div>

      <footer v-if="!readOnly" class="modal-foot detail-foot">
        <template v-if="confirmingDelete">
          <div class="min-w-0 flex-1">
            <p class="modal-error" role="alert">
              <Icon name="alert" class="mt-0.5 h-4 w-4 shrink-0" />
              <span>删除后，这段足迹和照片都会消失，无法恢复。</span>
            </p>
            <p v-if="deleteError" class="field-error" role="alert">{{ deleteError }}</p>
          </div>
          <div class="detail-actions">
            <button
              type="button"
              class="btn-ghost"
              :disabled="deleting"
              @click="cancelDelete"
            >
              先不删
            </button>
            <button
              type="button"
              class="btn-danger"
              :disabled="deleting"
              @click="confirmDelete"
            >
              <span v-if="deleting" class="spinner spinner-light" aria-hidden="true" />
              <Icon v-else name="trash" class="h-4 w-4" />
              {{ deleting ? '正在删除…' : '确认删除' }}
            </button>
          </div>
        </template>

        <template v-else>
          <div class="detail-actions">
            <button type="button" class="btn-danger-quiet" @click="requestDelete">
              <Icon name="trash" class="h-4 w-4" />
              删除
            </button>
            <button type="button" class="btn-primary" @click="startEdit">
              <Icon name="edit" class="h-4 w-4" />
              编辑
            </button>
          </div>
        </template>
      </footer>
    </div>
  </dialog>
</template>
