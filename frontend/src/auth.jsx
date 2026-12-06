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

  const value = useMemo(() => {
    const start = (session) => {
      tokenStore.set(session.token)
      setUser(session.user)
    }
    return {
      user,
      loading,
      login: async (username, password) => start(await api.login(username, password)),
      register: async (body) => start(await api.register(body)),
      logout: async () => {
        try {
          await api.logout()
        } finally {
          clear()
        }
      },
    }
  }, [user, loading, clear])

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export const useAuth = () => useContext(AuthContext)
