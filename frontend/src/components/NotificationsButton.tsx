import { useCallback, useEffect, useState } from 'react'
import { translations } from '../i18n/translations'
import { fetchNotificationsApi } from '../services/api'
import type { AppRoute, Language, UserProfile } from '../types/auth'

interface NotificationsButtonProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onNavigate: (route: AppRoute) => void
}

const OPEN_NOTIFICATIONS_EVENT = 'flow:open-notifications'
const OPEN_NOTIFICATIONS_FLAG = 'flow.openNotifications'

export function NotificationsButton({ lang, token, user, onNavigate }: NotificationsButtonProps) {
  const [unreadCount, setUnreadCount] = useState(0)
  const label = translations[lang].notifications.buttonLabel

  const loadUnread = useCallback(async () => {
    if (!token) return
    try {
      const feed = await fetchNotificationsApi(token)
      setUnreadCount(feed.unreadCount)
    } catch {
      // Keep the button available even if the feed cannot be loaded.
    }
  }, [token])

  useEffect(() => {
    if (!token) return
    void loadUnread()
    const timer = window.setInterval(() => {
      void loadUnread()
    }, 15000)
    const onFocus = () => {
      void loadUnread()
    }
    window.addEventListener('focus', onFocus)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [loadUnread, token])

  if (!token || !user) return null

  const handleClick = () => {
    sessionStorage.setItem(OPEN_NOTIFICATIONS_FLAG, '1')
    window.dispatchEvent(new Event(OPEN_NOTIFICATIONS_EVENT))
    onNavigate('home')
  }

  return (
    <button
      type="button"
      className={`ghost-btn emp-notify-nav-btn ${unreadCount > 0 ? 'has-unread' : ''}`}
      onClick={handleClick}
      title={label}
      aria-label={label}
    >
      <span>🔔 {label}</span>
      {unreadCount > 0 && <span className="emp-notify-badge">{unreadCount}</span>}
    </button>
  )
}

export function consumeOpenNotificationsRequest(): boolean {
  const pending = sessionStorage.getItem(OPEN_NOTIFICATIONS_FLAG) === '1'
  if (pending) sessionStorage.removeItem(OPEN_NOTIFICATIONS_FLAG)
  return pending
}

export { OPEN_NOTIFICATIONS_EVENT }
