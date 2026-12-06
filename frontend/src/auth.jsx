import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { api, setUnauthorizedHandler, tokenStore } from './api.js'

const AuthContext = createContext(null)

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(Boolean(tokenStore.get()))

  const clear = useCallback(() => {
    tokenStore.clear()
    setUser(null)
  }, [])

  useEffect(() => {
    setUnauthorizedHandler(clear)
    if (!tokenStore.get()) return
    api
      .me()
      .then(setUser)
      .catch(clear)
      .finally(() => setLoading(false))
  }, [clear])

  const value = useMemo(
    () => ({
      user,
      loading,
      async login(username, password) {
        const res = await api.login(username, password)
        tokenStore.set(res.token)
        setUser(res.user)
      },
      async register(body) {
        const res = await api.register(body)
        tokenStore.set(res.token)
        setUser(res.user)
      },
      async logout() {
        try {
          await api.logout()
        } finally {
          clear()
        }
      },
      refresh: () => api.me().then(setUser),
    }),
    [user, loading, clear],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
