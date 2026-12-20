import { useCallback, useEffect, useState } from 'react'
import './App.css'
import { CreateProjectPage } from './components/CreateProjectPage'
import { Dashboard } from './components/Dashboard'
import { EmployeePortal } from './components/EmployeePortal'
import { EmployeesPage } from './components/EmployeesPage'
import { HomePage } from './components/HomePage'
import { LoginPage } from './components/LoginPage'
import { MissionsPage } from './components/MissionsPage'
import { ReportsPage } from './components/ReportsPage'
import { fetchMeApi } from './services/api'
import type { AppRoute, Language, LoginResponse, UserProfile } from './types/auth'
import { clearSeenNotificationIds, markLoginSoundPending } from './utils/notificationSound'

const TOKEN_STORAGE_KEY = 'flow.auth.token'
const LANG_STORAGE_KEY = 'flow.ui.lang'

function readStoredToken(): string | null {
  return localStorage.getItem(TOKEN_STORAGE_KEY) ?? sessionStorage.getItem(TOKEN_STORAGE_KEY)
}

function readStoredLang(): Language {
  const saved = localStorage.getItem(LANG_STORAGE_KEY)
  return saved === 'en' ? 'en' : 'ar'
}

function readRoute(): AppRoute {
  const route = window.location.hash.replace(/^#\/?/, '')
  if (
    route === 'dashboard' ||
    route === 'reports' ||
    route === 'missions' ||
    route === 'employees' ||
    route === 'project-new'
  ) {
    return route
  }
  return 'home'
}

export function App() {
  const [lang, setLang] = useState<Language>(readStoredLang)
  const [token, setToken] = useState<string | null>(readStoredToken)
  const [user, setUser] = useState<UserProfile | null>(null)
  const [restoring, setRestoring] = useState<boolean>(() => readStoredToken() !== null)
  const [route, setRoute] = useState<AppRoute>(readRoute)

  useEffect(() => {
    const handleHashChange = () => setRoute(readRoute())
    window.addEventListener('hashchange', handleHashChange)
    return () => window.removeEventListener('hashchange', handleHashChange)
  }, [])

  const navigate = useCallback((next: AppRoute) => {
    window.location.hash = next === 'home' ? '/' : `/${next}`
    setRoute(next)
  }, [])

  useEffect(() => {
    document.documentElement.lang = lang
    document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr'
    localStorage.setItem(LANG_STORAGE_KEY, lang)
  }, [lang])

  useEffect(() => {
    if (!token) return

    let active = true
    fetchMeApi(token)
      .then((profile) => {
        if (active) {
          setUser(profile)
        }
      })
      .catch(() => {
        if (active) {
          localStorage.removeItem(TOKEN_STORAGE_KEY)
          sessionStorage.removeItem(TOKEN_STORAGE_KEY)
          setToken(null)
          setUser(null)
        }
      })
      .finally(() => {
        if (active) {
          setRestoring(false)
        }
      })

    return () => {
      active = false
    }
  }, [token])

  const handleToggleLang = useCallback(() => {
    setLang((prev) => (prev === 'ar' ? 'en' : 'ar'))
  }, [])

  const handleLoginSuccess = useCallback((response: LoginResponse, remember: boolean) => {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    sessionStorage.removeItem(TOKEN_STORAGE_KEY)
    if (remember) {
      localStorage.setItem(TOKEN_STORAGE_KEY, response.token)
    } else {
      sessionStorage.setItem(TOKEN_STORAGE_KEY, response.token)
    }
    setToken(response.token)
    setUser(response.user)
    setRestoring(false)
    markLoginSoundPending(response.user.id)
    navigate('dashboard')
  }, [navigate])

  const handleSignOut = useCallback(() => {
    localStorage.removeItem(TOKEN_STORAGE_KEY)
    sessionStorage.removeItem(TOKEN_STORAGE_KEY)
    clearSeenNotificationIds()
    setToken(null)
    setUser(null)
    navigate('home')
  }, [navigate])

  if (restoring) {
    return (
      <div className="boot-screen">
        <div className="boot-spinner" />
      </div>
    )
  }

  if (route === 'home') {
    return (
      <HomePage
        lang={lang}
        token={token}
        user={user}
        onToggleLang={handleToggleLang}
        onNavigate={navigate}
        onSignOut={handleSignOut}
      />
    )
  }

  if (route === 'reports') {
    return (
      <ReportsPage
        lang={lang}
        token={token}
        user={user}
        onToggleLang={handleToggleLang}
        onNavigate={navigate}
        onSignOut={handleSignOut}
      />
    )
  }

  if (route === 'missions') {
    return (
      <MissionsPage
        lang={lang}
        token={token}
        user={user}
        onToggleLang={handleToggleLang}
        onNavigate={navigate}
        onSignOut={handleSignOut}
      />
    )
  }

  if (token && user) {
    if (route === 'employees' && user.role === 'Management') {
      return (
        <EmployeesPage
          lang={lang}
          token={token}
          user={user}
          onToggleLang={handleToggleLang}
          onNavigate={navigate}
          onSignOut={handleSignOut}
        />
      )
    }

    if (route === 'project-new' && user.role === 'Management') {
      return (
        <CreateProjectPage
          lang={lang}
          token={token}
          user={user}
          onToggleLang={handleToggleLang}
          onSignOut={handleSignOut}
          onNavigate={navigate}
        />
      )
    }

    return user.role === 'Employee' ? (
      <EmployeePortal
        lang={lang}
        token={token}
        user={user}
        onToggleLang={handleToggleLang}
        onSignOut={handleSignOut}
        onNavigate={navigate}
      />
    ) : (
      <Dashboard
        lang={lang}
        token={token}
        user={user}
        onToggleLang={handleToggleLang}
        onSignOut={handleSignOut}
        onNavigate={navigate}
      />
    )
  }

  return (
    <LoginPage
      lang={lang}
      onToggleLang={handleToggleLang}
      onLoginSuccess={handleLoginSuccess}
    />
  )
}

export default App
