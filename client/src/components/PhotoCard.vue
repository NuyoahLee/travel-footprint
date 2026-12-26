<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Footprint } from '@/types'
import Icon from './Icon.vue'
import { footprintHeading } from '@/utils/format'

const props = defineProps<{
  footprint: Footprint
  highlighted: boolean
  index: number
}>()

defineEmits<{
  (event: 'select', id: number): void
  (event: 'hover', id: number | null): void
}>()

const tilts = ['-0.9deg', '0.7deg', '-0.4deg', '1.1deg', '-0.6deg', '0.9deg']
const imageFailed = ref(false)
const coverUrl = computed(() => props.footprint.photos[0]?.url ?? '')
const heading = computed(() => footprintHeading(props.footprint))
const placeLabel = computed(() => props.footprint.placeName.trim() || heading.value)
const cardStyle = computed<Record<string, string>>(() => ({
  '--tilt': tilts[props.index % tilts.length],
  '--delay': `${Math.min(props.index, 7) * 45}ms`,
}))

watch(
  () => coverUrl.value,
  () => {
    imageFailed.value = false
  },
)
</script>

<template>
  <button
    type="button"
    class="photo-card"
    :class="{ 'is-highlighted': highlighted }"
    :style="cardStyle"
    :aria-label="`查看足迹：${heading}`"
    @click="$emit('select', footprint.id)"
    @mouseenter="$emit('hover', footprint.id)"
    @mouseleave="$emit('hover', null)"
    @focus="$emit('hover', footprint.id)"
    @blur="$emit('hover', null)"
  >
    <span class="card-pin" aria-hidden="true" />
    <span class="card-photo">
      <img
        v-if="coverUrl && !imageFailed"
        :src="coverUrl"
        :alt="heading"
        :loading="index < 6 ? 'eager' : 'lazy'"
        decoding="async"
        draggable="false"
        @error="imageFailed = true"
      />
      <span v-else class="card-photo-missing">
        <Icon name="image" class="h-6 w-6" />
      </span>
      <span class="card-place">{{ placeLabel }}</span>
    </span>
  </button>
</template>
