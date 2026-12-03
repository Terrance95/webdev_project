/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useEffect, useState } from 'react'
import { getCurrentSession, logIn, logOut, signUp } from '../services/authService'

const UserContext = createContext(null)

export function UserProvider({ children }) {
  const [currentUser, setCurrentUser] = useState(null)
  const [loadingUser, setLoadingUser] = useState(true)
  const [sessionError, setSessionError] = useState('')

  const refreshUser = useCallback(async () => {
    const user = await getCurrentSession()
    setCurrentUser(user)
    setSessionError('')
    return user
  }, [])

  useEffect(() => {
    refreshUser()
      .catch(error => setSessionError(`Could not restore your player session: ${error.message}`))
      .finally(() => setLoadingUser(false))
  }, [refreshUser])

  const login = async credentials => {
    const user = await logIn(credentials)
    setCurrentUser(user)
    setSessionError('')
    return user
  }

  const signup = async credentials => {
    const user = await signUp(credentials)
    setCurrentUser(user)
    setSessionError('')
    return user
  }

  const logout = async () => {
    await logOut()
    setCurrentUser(null)
    setSessionError('')
  }

  return (
    <UserContext.Provider value={{
      currentUser,
      loadingUser,
      sessionError,
      login,
      signup,
      logout,
      refreshUser,
    }}>
      {children}
    </UserContext.Provider>
  )
}

export const useUser = () => useContext(UserContext)
