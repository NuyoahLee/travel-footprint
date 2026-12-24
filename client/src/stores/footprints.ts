import { defineStore } from 'pinia'
import { ApiError, getFootprints, updateFootprintWallOrder } from '@/api'
import type { Footprint } from '@/types'

function compareFootprints(first: Footprint, second: Footprint): number {
  const firstOrder = first.wallOrder
  const secondOrder = second.wallOrder
  if (firstOrder !== null && secondOrder !== null) {
    if (firstOrder !== secondOrder) return firstOrder - secondOrder
  } else if (firstOrder === null && secondOrder !== null) {
    return -1
  } else if (firstOrder !== null && secondOrder === null) {
    return 1
  }
  if (first.visitedAt && second.visitedAt) {
    const dateOrder = second.visitedAt.localeCompare(first.visitedAt)
    if (dateOrder !== 0) return dateOrder
  } else if (first.visitedAt) {
    return -1
  } else if (second.visitedAt) {
    return 1
  }
  return second.createdAt.localeCompare(first.createdAt)
}

const MUNICIPALITY_PROVINCES = new Set(['北京市', '天津市', '上海市', '重庆市'])

function normalizedCity(footprint: Footprint): string {
  const province = footprint.province?.trim() ?? ''
  if (province && MUNICIPALITY_PROVINCES.has(province)) return province
  return footprint.city?.trim() || province
}

export const useFootprintStore = defineStore('footprints', {
  state: () => ({
    footprints: [] as Footprint[],
    loading: false,
    loaded: false,
    error: null as string | null,
    hoveredId: null as number | null,
  }),
  getters: {
    footprintById: (state) => {
      return (id: number | null): Footprint | null => {
        if (id === null) return null
        return state.footprints.find((footprint) => footprint.id === id) ?? null
      }
    },
    provinceCount: (state) => {
      return new Set(
        state.footprints
          .map((footprint) => footprint.province?.trim())
          .filter((province): province is string => Boolean(province)),
      ).size
    },
    cityCount: (state) => {
      return new Set(
        state.footprints
          .map(normalizedCity)
          .filter(Boolean),
      ).size
    },
  },
  actions: {
    async load() {
      if (this.loading) return
      this.loading = true
      this.error = null
      try {
        this.footprints = await getFootprints()
        this.loaded = true
      } catch (error) {
        this.error =
          error instanceof ApiError ? error.message : '读取足迹失败，请稍后重试。'
      } finally {
        this.loading = false
      }
    },
    setHovered(id: number | null) {
      this.hoveredId = id
    },
    upsertFootprint(footprint: Footprint) {
      const index = this.footprints.findIndex((item) => item.id === footprint.id)
      if (index >= 0) {
        this.footprints.splice(index, 1, footprint)
      } else {
        this.footprints.push(footprint)
      }
      this.footprints.sort(compareFootprints)
    },
    removeFootprint(id: number) {
      this.footprints = this.footprints.filter((footprint) => footprint.id !== id)
      if (this.hoveredId === id) this.hoveredId = null
    },
    async reorderFootprints(ids: number[]) {
      const previous = [...this.footprints]
      const byId = new Map(this.footprints.map((footprint) => [footprint.id, footprint]))
      const ordered: Footprint[] = []
      let hasMissing = false
      ids.forEach((id, index) => {
        const footprint = byId.get(id)
        if (!footprint) {
          hasMissing = true
          return
        }
        ordered.push({ ...footprint, wallOrder: index })
      })
      if (hasMissing) {
        throw new ApiError('足迹列表已经变化，请刷新照片墙后再试。')
      }
      const orderedIds = new Set(ids)
      this.footprints = [
        ...ordered,
        ...this.footprints.filter((footprint) => !orderedIds.has(footprint.id)),
      ].sort(compareFootprints)
      try {
        await updateFootprintWallOrder(ids)
      } catch (error) {
        this.footprints = previous
        throw error
      }
    },
    reset() {
      this.footprints = []
      this.loading = false
      this.loaded = false
      this.error = null
      this.hoveredId = null
    },
  },
})
