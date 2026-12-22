<script setup lang="ts">
type IconName =
  | 'plus'
  | 'x'
  | 'pin'
  | 'upload'
  | 'image'
  | 'search'
  | 'calendar'
  | 'edit'
  | 'trash'
  | 'chevron-left'
  | 'chevron-right'
  | 'arrow-right'
  | 'check'
  | 'alert'
  | 'spark'
  | 'star'
  | 'minus'
  | 'globe'
  | 'map'
  | 'maximize'
  | 'minimize'
  | 'users'

const icons: Record<IconName, string[]> = {
  plus: ['M12 5v14', 'M5 12h14'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  pin: [
    'M12 21s7-5.3 7-11a7 7 0 1 0-14 0c0 5.7 7 11 7 11Z',
    'M14.5 10a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0Z',
  ],
  upload: [
    'M12 15V4',
    'M7.5 8.5 12 4l4.5 4.5',
    'M4 15.5v2.5a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2.5',
  ],
  image: [
    'M5 4h14a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
    'M8.5 10a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z',
    'm4.5 17 4.8-5 3.2 3.2 2.4-2.4 4.6 4.2',
  ],
  search: ['M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16Z', 'm21 21-4.2-4.2'],
  calendar: [
    'M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1Z',
    'M8 3v4',
    'M16 3v4',
    'M4 10h16',
  ],
  edit: ['M4 20l4.3-1 10-10a2.1 2.1 0 0 0-3-3l-10 10L4 20Z', 'm13.5 7.5 3 3'],
  trash: [
    'M5 7h14',
    'M9 7V4.8h6V7',
    'm7 7 .8 12.2h8.4L17 7',
    'M10 11v4.5',
    'M14 11v4.5',
  ],
  'chevron-left': ['m14.5 6-6 6 6 6'],
  'chevron-right': ['m9.5 6 6 6-6 6'],
  'arrow-right': ['M5 12h14', 'm14 7 5 5-5 5'],
  check: ['m5 12.5 4.5 4.5L19 7.5'],
  alert: [
    'M12 4 3.5 19.5h17L12 4Z',
    'M12 10v4.5',
    'M12 17.5h.01',
  ],
  spark: ['M12 3.5 13.8 9l5.7 1.8-5.7 1.8L12 18.3l-1.8-5.7L4.5 10.8 10.2 9 12 3.5Z'],
  star: ['M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.5 9.7l5.9-.9L12 3.5Z'],
  minus: ['M5 12h14'],
  globe: [
    'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
    'M3 12h18',
    'M12 3c2.4 2.3 3.6 5.3 3.6 9s-1.2 6.7-3.6 9c-2.4-2.3-3.6-5.3-3.6-9S9.6 5.3 12 3Z',
  ],
  map: [
    'M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20V6.5Z',
    'M9 4v13.5',
    'M15 6.5V20',
  ],
  maximize: ['M15 3h6v6', 'M9 21H3v-6', 'M21 3l-7 7', 'M3 21l7-7'],
  minimize: ['M4 14h6v6', 'M20 10h-6V4', 'M14 10l7-7', 'M3 21l7-7'],
  users: [
    'M17 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M9.5 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z',
    'M22 21v-2a4 4 0 0 0-3-4.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
  ],
}

const props = defineProps<{
  name: IconName
}>()
</script>

<template>
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="(path, index) in icons[props.name]" :key="index" :d="path" />
  </svg>
</template>
