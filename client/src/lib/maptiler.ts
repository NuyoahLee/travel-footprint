export const MAPTILER_KEY = import.meta.env.VITE_MAPTILER_KEY?.trim() || ''

export function mapTilerStyleUrl(): string | null {
  if (!MAPTILER_KEY) return null
  return `https://api.maptiler.com/maps/streets-v2/style.json?key=${encodeURIComponent(MAPTILER_KEY)}`
}
