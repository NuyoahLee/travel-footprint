import type { Footprint } from '@/types'

export function formatCompactDate(value: string | null): string {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  if (!year || !month || !day) return value
  return `${year}.${month}.${day}`
}

export function formatLongDate(value: string | null): string {
  if (!value) return ''
  const [year, month, day] = value.split('-')
  if (!year || !month || !day) return value
  return `${year}年${Number(month)}月${Number(day)}日`
}

export function footprintHeading(footprint: Footprint): string {
  return footprint.title?.trim() || footprint.placeName
}

export function footprintCardMeta(footprint: Footprint): string {
  const date = formatCompactDate(footprint.visitedAt)
  if (footprint.title) {
    return [footprint.placeName, date].filter(Boolean).join(' · ')
  }
  return date
}
