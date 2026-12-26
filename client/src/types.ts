export interface Photo {
  id: number
  url: string
  sortOrder: number
}

export interface Footprint {
  id: number
  title: string | null
  note: string | null
  visitedAt: string | null
  placeName: string
  address: string | null
  province: string | null
  city: string | null
  district: string | null
  lng: number
  lat: number
  createdAt: string
  updatedAt: string
  photos: Photo[]
  visibility: FootprintVisibility
  wallOrder: number | null
  country: string | null
  coordSystem: CoordinateSystem
}

export type FootprintVisibility = 'private' | 'friends'
export type CoordinateSystem = 'gcj02' | 'wgs84'

export interface SelectedPlace {
  name: string
  address: string
  province: string | null
  city: string | null
  district: string | null
  lng: number
  lat: number
  country?: string | null
  coordSystem?: CoordinateSystem
}

export interface PlaceResult extends SelectedPlace {
  id: string
  source: 'amap' | 'photon' | 'maptiler'
}

export interface PlaceSearchResponse {
  results: PlaceResult[]
  source: 'amap' | 'photon' | 'maptiler'
}

export interface AppConfig {
  amap: {
    jsKey: string | null
    jsKeys: string[]
    securityCode: string | null
  }
}

export type FootprintFormMode = 'create' | 'edit'

export interface AuthUser {
  id: string
  email: string
  nickname: string
  avatarUrl: string | null
  wallBackgroundUrl: string | null
  footprintAccess: FootprintAccessMode
}

export type FootprintAccessMode = 'all_friends' | 'selected_friends' | 'private'

export interface FriendProfile {
  id: string
  nickname: string
}

export type FriendshipStatus = 'pending' | 'accepted'
export type FriendshipDirection = 'incoming' | 'outgoing' | 'accepted'

export interface FriendRelationship {
  id: string
  otherId: string
  otherNickname: string
  status: FriendshipStatus
  direction: FriendshipDirection
  createdAt: string
}
