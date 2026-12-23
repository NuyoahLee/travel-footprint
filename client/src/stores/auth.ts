import { defineStore } from 'pinia'
import {
  changeAccountPassword,
  completeRegistration,
  getCurrentUser,
  loginAccount,
  logoutAccount,
  sendRegisterCode,
  sendEmailChangeRequest,
  updateFootprintAccess,
  updateProfileAvatar,
  updateProfileWallBackground,
  verifyEmailChangeRequest,
  verifyRegisterCode,
} from '@/api'
import type { AuthUser, FootprintAccessMode } from '@/types'

export const useAuthStore = defineStore('auth', {
  state: () => ({
    user: null as AuthUser | null,
    initialized: false,
    initializing: false,
  }),
  getters: {
    authenticated: (state) => state.user !== null,
  },
  actions: {
    async initialize() {
      if (this.initialized || this.initializing) return
      this.initializing = true
      try {
        this.user = await getCurrentUser()
      } catch {
        this.user = null
      } finally {
        this.initialized = true
        this.initializing = false
      }
    },
    async login(email: string, password: string, remember: boolean) {
      this.user = await loginAccount(email, password, remember)
      this.initialized = true
    },
    async sendRegisterCode(email: string) {
      await sendRegisterCode(email)
    },
    async verifyRegisterCode(email: string, code: string) {
      const result = await verifyRegisterCode(email, code)
      if (result.existing && result.user) {
        this.user = result.user
        this.initialized = true
      }
      return result
    },
    async completeRegistration(nickname: string, password: string) {
      this.user = await completeRegistration(nickname, password)
      this.initialized = true
    },
    async updateAvatar(file: File) {
      this.user = await updateProfileAvatar(file)
      this.initialized = true
    },
    async updateWallBackground(file: File) {
      this.user = await updateProfileWallBackground(file)
      this.initialized = true
    },
    async updateFootprintAccess(mode: FootprintAccessMode, viewerIds: string[]) {
      this.user = await updateFootprintAccess(mode, viewerIds)
      this.initialized = true
    },
    async changePassword(currentPassword: string, newPassword: string) {
      await changeAccountPassword(currentPassword, newPassword)
    },
    async sendEmailChange(newEmail: string) {
      await sendEmailChangeRequest(newEmail)
    },
    async verifyEmailChange(newEmail: string, code: string) {
      this.user = await verifyEmailChangeRequest(newEmail, code)
      this.initialized = true
    },
    async refreshProfile() {
      const user = await getCurrentUser()
      if (user) this.user = user
      return user
    },
    async logout() {
      try {
        await logoutAccount()
      } finally {
        this.clear()
      }
    },
    clear() {
      this.user = null
      this.initialized = true
    },
  },
})
