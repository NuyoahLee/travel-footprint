import { defineStore } from 'pinia'
import {
  getCurrentUser,
  loginAccount,
  logoutAccount,
  registerAccount,
} from '@/api'
import type { AuthUser } from '@/types'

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
    async register(
      registrationToken: string,
      nickname: string,
      password: string,
    ) {
      this.user = await registerAccount(registrationToken, nickname, password)
      this.initialized = true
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
