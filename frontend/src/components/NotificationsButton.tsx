import { useCallback, useEffect, useRef, useState } from 'react'
import { translations } from '../i18n/translations'
import {
  fetchNotificationsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
} from '../services/api'
import type { AppRoute, EmployeeNotification, Language, UserProfile } from '../types/auth'
import {
  consumeLoginSoundPending,
  isNotificationSoundEnabled,
  playNotificationSound,
  readSeenNotificationIds,
  saveSeenNotificationIds,
  setNotificationSoundEnabled,
  unlockNotificationAudio,
} from '../utils/notificationSound'

interface NotificationsButtonProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onNavigate: (route: AppRoute) => void
}

const OPEN_NOTIFICATIONS_EVENT = 'flow:open-notifications'
const OPEN_NOTIFICATIONS_FLAG = 'flow.openNotifications'
const POLL_INTERVAL_MS = 10000

function isPriorityComment(item: EmployeeNotification): boolean {
  return (
    item.type === 'TaskComment' &&
    (item.title.includes('أولوية قصوى') ||
      item.title.includes('عاجل') ||
      item.title.includes('سرعة التنفيذ'))
  )
}

export function NotificationsButton({ lang, token, user, onNavigate }: NotificationsButtonProps) {
  const [items, setItems] = useState<EmployeeNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [loading, setLoading] = useState(false)
  const [open, setOpen] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isNotificationSoundEnabled())
  const [markingAll, setMarkingAll] = useState(false)
  const [pulse, setPulse] = useState(false)
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const pulseTimerRef = useRef<number | null>(null)

  const t = translations[lang]
  const n = t.notifications
  const d = t.dashboard

  const loadFeed = useCallback(
    async (allowSound: boolean) => {
      if (!token || !user) return
      try {
        const feed = await fetchNotificationsApi(token)
        setItems(feed.items)
        setUnreadCount(feed.unreadCount)

        const seen = readSeenNotificationIds(user.id)
        const currentIds = new Set(feed.items.map((item) => item.id))
        const loginSoundPending = consumeLoginSoundPending(user.id)
        const unreadItems = feed.items.filter((item) => !item.isRead)

        const triggerAlert = (targetItems: EmployeeNotification[]) => {
          const hasUrgent = targetItems.some(isPriorityComment)
          void playNotificationSound(hasUrgent ? 'urgent' : 'normal')
          setPulse(true)
          if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current)
          pulseTimerRef.current = window.setTimeout(() => setPulse(false), 3200)
        }

        if (seen === null) {
          saveSeenNotificationIds(user.id, currentIds)
          // Immediately play the alert sound on login (or fresh session) when unread notifications exist.
          if (unreadItems.length > 0) {
            triggerAlert(unreadItems)
          }
          return
        }

        const newlyArrivedUnread = unreadItems.filter((item) => !seen.has(item.id))
        const merged = new Set([...seen, ...currentIds])
        saveSeenNotificationIds(user.id, merged)

        if (loginSoundPending && unreadItems.length > 0) {
          triggerAlert(unreadItems)
          return
        }

        if (allowSound && newlyArrivedUnread.length > 0) {
          triggerAlert(newlyArrivedUnread)
        }
      } catch {
        // Keep the button available even if the feed cannot be loaded.
      }
    },
    [token, user],
  )

  useEffect(() => {
    unlockNotificationAudio()
    if (!token || !user) return

    void loadFeed(false)
    const timer = window.setInterval(() => {
      void loadFeed(true)
    }, POLL_INTERVAL_MS)
    const onFocus = () => {
      void loadFeed(true)
    }
    window.addEventListener('focus', onFocus)

    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
      if (pulseTimerRef.current) window.clearTimeout(pulseTimerRef.current)
    }
  }, [loadFeed, token, user])

  useEffect(() => {
    if (!open) return
    const handleOutside = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleKey)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleKey)
    }
  }, [open])

  if (!token || !user) return null

  const formatTime = (iso: string) => {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return ''
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
  }

  const handleToggleOpen = async () => {
    unlockNotificationAudio()
    const nextOpen = !open
    setOpen(nextOpen)
    if (nextOpen) {
      setLoading(true)
      try {
        await loadFeed(true)
      } finally {
        setLoading(false)
      }
    }
  }

  const handleToggleSound = () => {
    unlockNotificationAudio()
    const next = !soundEnabled
    setSoundEnabled(next)
    setNotificationSoundEnabled(next)
    if (next) {
      void playNotificationSound('normal', true)
    }
  }

  const handleTestSound = () => {
    unlockNotificationAudio()
    void playNotificationSound('urgent', true)
  }

  const handleRefresh = async () => {
    unlockNotificationAudio()
    setLoading(true)
    try {
      await loadFeed(true)
    } finally {
      setLoading(false)
    }
  }

  const handleMarkRead = async (item: EmployeeNotification) => {
    if (item.isRead) return
    try {
      await markNotificationReadApi(token, item.id)
      const nowIso = new Date().toISOString()
      setItems((prev) =>
        prev.map((entry) =>
          entry.id === item.id ? { ...entry, isRead: true, readAtUtc: nowIso } : entry,
        ),
      )
      setUnreadCount((prev) => Math.max(0, prev - 1))
    } catch {
      // Ignore transient errors.
    }
  }

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return
    setMarkingAll(true)
    try {
      await markAllNotificationsReadApi(token)
      const nowIso = new Date().toISOString()
      setItems((prev) =>
        prev.map((entry) => (entry.isRead ? entry : { ...entry, isRead: true, readAtUtc: nowIso })),
      )
      setUnreadCount(0)
    } catch {
      // Ignore transient errors.
    } finally {
      setMarkingAll(false)
    }
  }

  const goToEmployeeNotifications = () => {
    setOpen(false)
    sessionStorage.setItem(OPEN_NOTIFICATIONS_FLAG, '1')
    onNavigate('dashboard')
    window.dispatchEvent(new Event(OPEN_NOTIFICATIONS_EVENT))
  }

  const handleItemClick = (item: EmployeeNotification) => {
    if (!item.isRead) {
      void handleMarkRead(item)
    }
    if (item.type === 'MissionAssigned' || item.entityType === 'Mission') {
      setOpen(false)
      sessionStorage.setItem('flow_open_mission_id', item.entityId)
      onNavigate('missions')
      window.dispatchEvent(new CustomEvent('flow:open-mission', { detail: item.entityId }))
      return
    }
    if (item.type === 'ProjectApprovalPending' || item.entityType === 'Project') {
      setOpen(false)
      sessionStorage.setItem('flow_open_project_id', item.entityId)
      onNavigate('dashboard')
      window.dispatchEvent(new CustomEvent('flow:open-project', { detail: item.entityId }))
      return
    }
    if (user.role === 'Employee') {
      goToEmployeeNotifications()
    } else if (item.type === 'TaskCompleted') {
      setOpen(false)
      onNavigate('reports')
    }
  }

  return (
    <div className="emp-notify-wrap" ref={wrapRef}>
      <button
        type="button"
        className={`ghost-btn emp-notify-nav-btn ${unreadCount > 0 ? 'has-unread' : ''} ${
          pulse ? 'pulse' : ''
        }`}
        onClick={() => void handleToggleOpen()}
        title={n.buttonLabel}
        aria-label={n.buttonLabel}
        aria-expanded={open}
        aria-haspopup="dialog"
      >
        <span>🔔 {n.buttonLabel}</span>
        {unreadCount > 0 && <span className="emp-notify-badge">{unreadCount}</span>}
      </button>

      {open && (
        <div className="emp-notify-popover" role="dialog" aria-label={n.panelTitle}>
          <div className="emp-notify-popover-head">
            <div>
              <strong>🔔 {n.panelTitle}</strong>
              {unreadCount > 0 && (
                <span className="emp-notify-count-pill">
                  {unreadCount} {n.unreadLabel}
                </span>
              )}
            </div>
            <div className="emp-notify-popover-tools">
              <button
                type="button"
                className={`ghost-btn emp-notify-icon-btn ${soundEnabled ? 'sound-on' : 'sound-off'}`}
                onClick={handleToggleSound}
                title={soundEnabled ? n.soundOnLabel : n.soundOffLabel}
                aria-label={soundEnabled ? n.soundOnLabel : n.soundOffLabel}
              >
                {soundEnabled ? '🔊' : '🔇'}
              </button>
              <button
                type="button"
                className="ghost-btn emp-notify-icon-btn"
                onClick={() => void handleRefresh()}
                title={t.missions.refreshBtn}
                aria-label={t.missions.refreshBtn}
                disabled={loading}
              >
                ⟳
              </button>
            </div>
          </div>

          <div className="emp-notify-popover-subactions">
            <span className="emp-notify-sound-state">
              {soundEnabled ? n.soundOnLabel : n.soundOffLabel}
            </span>
            <div className="emp-notify-subaction-links">
              <button
                type="button"
                className="emp-notify-text-btn"
                onClick={handleTestSound}
              >
                🔊 {n.testSoundLabel}
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="emp-notify-text-btn"
                  onClick={() => void handleMarkAllRead()}
                  disabled={markingAll}
                >
                  {n.markAllRead}
                </button>
              )}
            </div>
          </div>

          <div className="emp-notify-popover-body">
            {(() => {
              const unreadItems = items.filter((item) => !item.isRead)
              if (loading && unreadItems.length === 0) {
                return <div className="emp-notify-popover-empty">{n.loadingLabel}</div>
              }
              if (unreadItems.length === 0) {
                return <div className="emp-notify-popover-empty">{n.empty}</div>
              }
              return (
                <ul className="emp-notify-popover-list">
                  {unreadItems.slice(0, 12).map((item) => {
                  const isMission = item.type === 'MissionAssigned'
                  const isProjectPending = item.type === 'ProjectApprovalPending'
                  const isTaskComment = item.type === 'TaskComment'
                  const isTaskCompleted = item.type === 'TaskCompleted'
                  const isReportApproved = item.type === 'ReportApproved'
                  const isDailyReminder = item.type === 'DailyReportReminder'
                  const isUrgent =
                    isTaskComment &&
                    (item.title.includes('أولوية قصوى') || item.title.includes('عاجل'))
                  const pillClass = isMission || isProjectPending
                    ? 'mission'
                    : isTaskCompleted || isReportApproved
                      ? 'completed'
                      : isDailyReminder
                        ? 'reminder'
                        : isUrgent
                          ? 'urgent'
                          : isTaskComment
                            ? 'comment'
                            : 'task'
                  const pillLabel = isMission
                    ? t.navMissions
                    : isProjectPending
                      ? n.projectPendingPill
                      : isReportApproved
                        ? n.reportApprovedPill
                        : isTaskCompleted
                          ? n.taskCompletedPill
                          : isDailyReminder
                            ? n.dailyReportReminderPill
                            : isUrgent
                              ? n.taskCommentUrgentPill
                              : isTaskComment
                                ? n.taskCommentPill
                                : d.taskLabel
                  const itemTitle = isMission
                    ? n.missionTitle
                    : isProjectPending
                      ? item.title || n.projectPendingTitle
                      : isReportApproved
                        ? n.reportApprovedTitle
                        : isTaskCompleted
                          ? n.taskCompletedTitle
                          : isDailyReminder
                            ? n.dailyReportReminderTitle
                            : isTaskComment
                              ? item.title || n.taskCommentTitle
                              : n.taskTitle
                  const itemMessage =
                    isProjectPending ||
                    isTaskComment ||
                    isTaskCompleted ||
                    isReportApproved ||
                    isDailyReminder
                      ? item.message
                      : `${isMission ? n.missionBodyTemplate : n.taskBodyTemplate} ${
                          item.itemTitle || item.title
                        }`

                  return (
                    <li key={item.id}>
                      <button
                        type="button"
                        className={`emp-notify-popover-item ${item.isRead ? 'read' : 'unread'} ${
                          isUrgent ? 'urgent' : ''
                        }`}
                        onClick={() => handleItemClick(item)}
                      >
                        <div className="emp-notify-card-top">
                          <span className={`emp-notify-type-pill ${pillClass}`}>{pillLabel}</span>
                          {!item.isRead && (
                            <span className="emp-notify-unread-dot">{n.unreadLabel}</span>
                          )}
                          <span className="emp-notify-time">{formatTime(item.createdAtUtc)}</span>
                        </div>
                        <strong>{itemTitle}</strong>
                        <p>{itemMessage}</p>
                        {(item.contextName || item.createdByName) && (
                          <div className="emp-notify-popover-meta">
                            {item.contextName && <span>{item.contextName}</span>}
                            {item.createdByName && (
                              <span>
                                {n.byLabel} {item.createdByName}
                              </span>
                            )}
                          </div>
                        )}
                      </button>
                    </li>
                  )
                })}
                </ul>
              )
            })()}
          </div>

          {user.role === 'Employee' && (
            <div className="emp-notify-popover-foot">
              <button
                type="button"
                className="primary-btn emp-notify-open-btn"
                onClick={goToEmployeeNotifications}
              >
                {n.openAllInPortal}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

export function consumeOpenNotificationsRequest(): boolean {
  const pending = sessionStorage.getItem(OPEN_NOTIFICATIONS_FLAG) === '1'
  if (pending) sessionStorage.removeItem(OPEN_NOTIFICATIONS_FLAG)
  return pending
}

export { OPEN_NOTIFICATIONS_EVENT }
