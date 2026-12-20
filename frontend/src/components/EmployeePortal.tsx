import { AppTopbar } from './AppTopbar'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { translations, translateError } from '../i18n/translations'
import { OPEN_NOTIFICATIONS_EVENT, consumeOpenNotificationsRequest } from './NotificationsButton'
import {
  isNotificationSoundEnabled,
  playNotificationSound,
  setNotificationSoundEnabled,
  unlockNotificationAudio,
} from '../utils/notificationSound'
import {
  ApiError,
  addTaskDailyReportApi,
  addMissionFilesApi,
  addMissionNoteApi,
  addMissionTaskApi,
  downloadMissionFileApi,
  downloadProjectFileApi,
  fetchNotificationsApi,
  fetchProjectsApi,
  markAllNotificationsReadApi,
  markNotificationReadApi,
  startTaskApi,
  toggleMissionTaskApi,
  updateMissionBriefApi,
  updateMissionClientContactApi,
  updateMissionStatusApi,
} from '../services/api'
import type {
  AppRoute,
  EmployeeNotification,
  Language,
  Mission,
  MissionStatus,
  Project,
  ProjectTask,
  UserProfile,
} from '../types/auth'


function todayInputValue(): string {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

interface EmployeePortalProps {
  lang: Language
  token: string
  user: UserProfile
  onToggleLang: () => void
  onSignOut: () => void
  onNavigate: (route: AppRoute) => void
}

export function EmployeePortal({
  lang,
  token,
  user,
  onToggleLang,
  onSignOut,
  onNavigate,
}: EmployeePortalProps) {
  const t = translations[lang]
  const d = t.dashboard

  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [projectView, setProjectView] = useState<'current' | 'completed'>('current')
  const [taskView, setTaskView] = useState<'current' | 'completed'>('current')
  const [openProjectId, setOpenProjectId] = useState<string | null>(null)
  const [openTaskId, setOpenTaskId] = useState<string | null>(null)
  const [openingTaskId, setOpeningTaskId] = useState<string | null>(null)
  const [taskNotice, setTaskNotice] = useState<string | null>(null)
  const [dailyReportDate, setDailyReportDate] = useState(todayInputValue)
  const [dailyReportPercent, setDailyReportPercent] = useState(0)
  const [dailyReportSummary, setDailyReportSummary] = useState('')
  const [dailyReportError, setDailyReportError] = useState<string | null>(null)
  const [savingDailyReport, setSavingDailyReport] = useState(false)
  const [notifications, setNotifications] = useState<EmployeeNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [showAllNotifications, setShowAllNotifications] = useState(false)
  const [busyNotificationId, setBusyNotificationId] = useState<string | null>(null)
  const [markingAllRead, setMarkingAllRead] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => isNotificationSoundEnabled())
  const [openMission, setOpenMission] = useState<Mission | null>(null)
  const [missionModalLoading] = useState(false)
  const [missionModalError, setMissionModalError] = useState<string | null>(null)
  const [missionModalNotice, setMissionModalNotice] = useState<string | null>(null)
  const [updatingMissionStatus, setUpdatingMissionStatus] = useState(false)
  const [downloadingMissionFileId, setDownloadingMissionFileId] = useState<string | null>(null)
  const [uploadingMissionFiles, setUploadingMissionFiles] = useState(false)
  const [newMissionTaskTitle, setNewMissionTaskTitle] = useState('')
  const [addingMissionTask, setAddingMissionTask] = useState(false)
  const [togglingMissionTaskId, setTogglingMissionTaskId] = useState<string | null>(null)
  const [missionDraftBrief, setMissionDraftBrief] = useState('')
  const [savingMissionBrief, setSavingMissionBrief] = useState(false)
  const [newMissionNoteText, setNewMissionNoteText] = useState('')
  const [addingMissionNote, setAddingMissionNote] = useState(false)
  const [editingClientContact, setEditingClientContact] = useState(false)
  const [draftClientName, setDraftClientName] = useState('')
  const [draftClientContact, setDraftClientContact] = useState('')
  const [savingClientContact, setSavingClientContact] = useState(false)
  const [copiedMissionContact, setCopiedMissionContact] = useState(false)
  const notificationsSectionRef = useRef<HTMLElement | null>(null)
  const n = t.notifications
  const m = t.missions

  const loadProjects = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const list = await fetchProjectsApi(token)
      setProjects(list)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setLoading(false)
    }
  }, [lang, onSignOut, t.errors.UNKNOWN, token])

  useEffect(() => {
    void loadProjects()
  }, [loadProjects])

  const syncNotifications = useCallback(async () => {
    try {
      const feed = await fetchNotificationsApi(token)
      setNotifications(feed.items)
      setUnreadCount(feed.unreadCount)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
      }
    }
  }, [onSignOut, token])

  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const feed = await fetchNotificationsApi(token)
        if (!cancelled) {
          setNotifications(feed.items)
          setUnreadCount(feed.unreadCount)
        }
      } catch (err) {
        if (!cancelled && err instanceof ApiError && err.status === 401) {
          onSignOut()
        }
      }
    }

    void run()
    const timer = window.setInterval(() => {
      void run()
    }, 15000)

    const onFocus = () => {
      void run()
    }
    window.addEventListener('focus', onFocus)

    return () => {
      cancelled = true
      window.clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [onSignOut, token])

  const allMyTasks = useMemo(
    () =>
      projects.flatMap((project) =>
        project.tasks
          .filter(
            (task) =>
              task.employeeId === user.id ||
              (task.assignees ?? []).some((assignee) => assignee.id === user.id),
          )
          .map((task) => ({ task, project })),
      ),
    [projects, user.id],
  )

  const myTasks = useMemo(
    () =>
      allMyTasks.filter(({ task }) =>
        taskView === 'completed' ? task.status === 'Done' : task.status !== 'Done',
      ),
    [allMyTasks, taskView],
  )

  const filteredProjects = useMemo(() => {
    const query = search.trim().toLowerCase()
    return projects.filter((project) => {
      const matchesQuery =
        !query ||
        project.name.toLowerCase().includes(query) ||
        (project.description ?? '').toLowerCase().includes(query)
      const isCompleted = project.status === 'Completed'
      const matchesView = projectView === 'completed' ? isCompleted : !isCompleted
      return matchesQuery && matchesView
    })
  }, [projects, search, projectView])

  const openProject = projects.find((project) => project.id === openProjectId) ?? null
  const openTaskProject = projects.find((project) => project.tasks.some((t) => t.id === openTaskId)) ?? null
  const openTask = openTaskProject?.tasks.find((t) => t.id === openTaskId) ?? null
  const openTaskReports = [...(openTask?.dailyReports ?? [])].sort(
    (a, b) =>
      b.reportDate.localeCompare(a.reportDate) ||
      b.createdAtUtc.localeCompare(a.createdAtUtc),
  )

  const formatDate = (iso: string | null, withTime = false) => {
    if (!iso) return d.projectNoDate
    const locale = lang === 'ar' ? 'ar-EG' : 'en-US'
    return withTime
      ? new Date(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' })
      : new Date(iso).toLocaleDateString(locale, { dateStyle: 'medium' })
  }

  const statusLabel = (status: string) => {
    if (status === 'Todo') return d.taskStatusTodo
    if (status === 'InProgress') return d.taskStatusInProgress
    if (status === 'Done') return d.taskStatusDone
    if (status === 'New') return d.projectStatusNew
    if (status === 'Completed') return d.projectStatusCompleted
    if (status === 'OnHold') return d.projectStatusOnHold
    return d.projectStatusInProgress
  }

  const taskRows = (project: Project) =>
    project.tasks.filter((task: ProjectTask) => {
      const isUnassigned =
        (!task.employeeId ||
          task.employeeId === '00000000-0000-0000-0000-000000000000') &&
        (task.assignees ?? []).length === 0
      const mine =
        task.employeeId === user.id ||
        (task.assignees ?? []).some((assignee) => assignee.id === user.id)
      return mine || isUnassigned
    })

  const handleOpenTask = async (projectId: string, task: ProjectTask) => {
    setOpenTaskId(task.id)
    setTaskNotice(null)
    setDailyReportError(null)
    setDailyReportSummary('')
    setDailyReportDate(todayInputValue())
    setDailyReportPercent(task.completionPercent ?? 0)
    if (task.status !== 'Todo') return

    setOpeningTaskId(task.id)
    try {
      const updated = await startTaskApi(token, projectId, task.id)
      setProjects((prev) =>
        prev.map((p) =>
          p.id !== projectId
            ? p
            : { ...p, tasks: p.tasks.map((t) => (t.id === updated.id ? updated : t)) },
        ),
      )
      if (updated.status === 'InProgress') {
        setTaskNotice(d.taskStartedNotice)
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      // still show the task details even if the status update failed
    } finally {
      setOpeningTaskId(null)
    }
  }

  const handleSaveDailyReport = async () => {
    if (!openTask || !openTaskProject) return
    const summary = dailyReportSummary.trim()
    if (summary.length < 2) {
      setDailyReportError(t.errors.INVALID_REPORT_SUMMARY)
      return
    }

    setSavingDailyReport(true)
    setDailyReportError(null)
    setTaskNotice(null)
    try {
      const updated = await addTaskDailyReportApi(token, openTaskProject.id, openTask.id, {
        reportDate: dailyReportDate || null,
        completionPercent: Number(dailyReportPercent),
        summary,
      })
      setProjects((prev) =>
        prev.map((project) =>
          project.id !== openTaskProject.id
            ? project
            : {
                ...project,
                tasks: project.tasks.map((task) => (task.id === updated.id ? updated : task)),
              },
        ),
      )
      setDailyReportSummary('')
      setDailyReportPercent(updated.completionPercent ?? Number(dailyReportPercent))
      setTaskNotice(d.dailyReportSaved)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setDailyReportError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setSavingDailyReport(false)
    }
  }

  const handleMarkNotificationRead = async (notification: EmployeeNotification) => {
    if (notification.isRead) return
    setBusyNotificationId(notification.id)
    try {
      const updated = await markNotificationReadApi(token, notification.id)
      setNotifications((prev) => prev.map((item) => (item.id === updated.id ? updated : item)))
      setUnreadCount((prev) => Math.max(0, prev - 1))
    } catch {
      // ignore transient errors
    } finally {
      setBusyNotificationId(null)
    }
  }

  const handleMarkAllRead = async () => {
    if (unreadCount === 0) return
    setMarkingAllRead(true)
    try {
      await markAllNotificationsReadApi(token)
      const nowIso = new Date().toISOString()
      setNotifications((prev) =>
        prev.map((item) => (item.isRead ? item : { ...item, isRead: true, readAtUtc: nowIso })),
      )
      setUnreadCount(0)
    } catch {
      // ignore transient errors
    } finally {
      setMarkingAllRead(false)
    }
  }

  const handleOpenNotificationTarget = async (notification: EmployeeNotification) => {
    if (!notification.isRead) {
      void handleMarkNotificationRead(notification)
    }

    if (notification.type === 'MissionAssigned') {
      sessionStorage.setItem('flow_open_mission_id', notification.entityId)
      onNavigate('missions')
      window.dispatchEvent(
        new CustomEvent('flow:open-mission', { detail: notification.entityId }),
      )
      return
    }

    // Task notification: locate the specific task inside loaded projects or reload projects first
    let currentProjects = projects
    let targetProject = currentProjects.find(
      (p) =>
        p.id === notification.relatedProjectId ||
        p.tasks.some((tk) => tk.id === notification.entityId),
    )
    let targetTask = targetProject?.tasks.find((tk) => tk.id === notification.entityId) ?? null

    if (!targetProject || !targetTask) {
      try {
        currentProjects = await fetchProjectsApi(token)
        setProjects(currentProjects)
        targetProject = currentProjects.find(
          (p) =>
            p.id === notification.relatedProjectId ||
            p.tasks.some((tk) => tk.id === notification.entityId),
        )
        targetTask = targetProject?.tasks.find((tk) => tk.id === notification.entityId) ?? null
      } catch {
        // fallback handled below
      }
    }

    if (targetProject && targetTask) {
      await handleOpenTask(targetProject.id, targetTask)
    }
  }

  const handleUpdateModalMissionStatus = async (status: MissionStatus) => {
    if (!openMission) return
    setUpdatingMissionStatus(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await updateMissionStatusApi(token, openMission.id, status)
      setOpenMission(updated)
      setMissionModalNotice(m.statusUpdatedSuccess)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.MISSION_UPDATE_FAILED,
      )
    } finally {
      setUpdatingMissionStatus(false)
    }
  }

  const handleUploadModalMissionFiles = async (files: FileList | null) => {
    if (!openMission || !files || files.length === 0) return
    setUploadingMissionFiles(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await addMissionFilesApi(token, openMission.id, Array.from(files))
      setOpenMission(updated)
      setMissionModalNotice(m.filesAddedSuccess)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.MISSION_FILE_UPLOAD_FAILED,
      )
    } finally {
      setUploadingMissionFiles(false)
    }
  }

  const handleAddModalMissionTask = async () => {
    if (!openMission) return
    const trimmed = newMissionTaskTitle.trim()
    if (!trimmed) {
      setMissionModalError(t.errors.MISSION_TASK_TITLE_REQUIRED)
      return
    }
    setAddingMissionTask(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await addMissionTaskApi(token, openMission.id, trimmed)
      setOpenMission(updated)
      setNewMissionTaskTitle('')
      setMissionModalNotice(m.missionTaskAdded)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setAddingMissionTask(false)
    }
  }

  const handleToggleModalMissionTask = async (taskId: string, isCompleted: boolean) => {
    if (!openMission) return
    setTogglingMissionTaskId(taskId)
    setMissionModalError(null)
    try {
      const updated = await toggleMissionTaskApi(token, openMission.id, taskId, isCompleted)
      setOpenMission(updated)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setTogglingMissionTaskId(null)
    }
  }

  const handleSaveModalMissionBrief = async () => {
    if (!openMission) return
    setSavingMissionBrief(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await updateMissionBriefApi(token, openMission.id, missionDraftBrief)
      setOpenMission(updated)
      setMissionDraftBrief(updated.brief ?? '')
      setMissionModalNotice(m.missionNotesSaved)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.MISSION_UPDATE_FAILED,
      )
    } finally {
      setSavingMissionBrief(false)
    }
  }

  const handleAddModalMissionNote = async () => {
    if (!openMission) return
    const trimmed = newMissionNoteText.trim()
    if (!trimmed) {
      setMissionModalError(t.errors.MISSION_NOTE_REQUIRED)
      return
    }
    setAddingMissionNote(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await addMissionNoteApi(token, openMission.id, trimmed)
      setOpenMission(updated)
      setNewMissionNoteText('')
      setMissionModalNotice(m.missionNoteAdded)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setAddingMissionNote(false)
    }
  }

  const handleSaveModalClientContact = async () => {
    if (!openMission) return
    const trimmedContact = draftClientContact.trim()
    if (!trimmedContact) {
      setMissionModalError(m.validationContact)
      return
    }
    setSavingClientContact(true)
    setMissionModalError(null)
    setMissionModalNotice(null)
    try {
      const updated = await updateMissionClientContactApi(
        token,
        openMission.id,
        draftClientName,
        trimmedContact,
      )
      setOpenMission(updated)
      setDraftClientName(updated.clientName ?? '')
      setDraftClientContact(updated.clientContact ?? '')
      setEditingClientContact(false)
      setMissionModalNotice(m.clientContactSaved)
    } catch (err) {
      setMissionModalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setSavingClientContact(false)
    }
  }

  const handleDownloadModalMissionFile = async (missionId: string, fileId: string, fileName: string) => {
    setDownloadingMissionFileId(fileId)
    setMissionModalError(null)
    try {
      await downloadMissionFileApi(token, missionId, fileId, fileName)
    } catch {
      setMissionModalError(t.errors.FILE_NOT_FOUND)
    } finally {
      setDownloadingMissionFileId(null)
    }
  }

  const handleCopyModalContact = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedMissionContact(true)
      window.setTimeout(() => setCopiedMissionContact(false), 1800)
    } catch {
      // clipboard unavailable
    }
  }

  const jumpToNotifications = useCallback(() => {
    setShowAllNotifications(true)
    notificationsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [])

  useEffect(() => {
    const openNotifications = () => {
      consumeOpenNotificationsRequest()
      jumpToNotifications()
    }
    const checkPending = () => {
      if (consumeOpenNotificationsRequest()) jumpToNotifications()
    }
    checkPending()
    window.addEventListener(OPEN_NOTIFICATIONS_EVENT, openNotifications)
    return () => window.removeEventListener(OPEN_NOTIFICATIONS_EVENT, openNotifications)
  }, [jumpToNotifications])

  const visibleNotifications = useMemo(
    () => (showAllNotifications ? notifications : notifications.slice(0, 5)),
    [notifications, showAllNotifications],
  )

  return (
    <div className="dash-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        activeRoute="dashboard"
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main">
        <section className="employee-portal-intro">
          <h2>{d.employeeWorkspaceTitle}</h2>
          <p>{d.employeeWorkspaceBody}</p>
        </section>

        <section
          ref={notificationsSectionRef}
          className={`users-panel emp-notifications-panel ${unreadCount > 0 ? 'has-unread' : ''}`}
        >
          <div className="panel-header emp-notify-header">
            <div>
              <div className="emp-notify-title-row">
                <h2>🔔 {n.panelTitle}</h2>
                {unreadCount > 0 && (
                  <span className="emp-notify-count-pill">
                    {unreadCount} {n.unreadLabel}
                  </span>
                )}
              </div>
              <p>{n.panelSubtitle}</p>
            </div>
            <div className="emp-notify-toolbar-actions">
              <button
                type="button"
                className={`ghost-btn emp-notify-icon-btn ${soundEnabled ? 'sound-on' : 'sound-off'}`}
                onClick={() => {
                  unlockNotificationAudio()
                  const next = !soundEnabled
                  setSoundEnabled(next)
                  setNotificationSoundEnabled(next)
                  if (next) void playNotificationSound('normal', true)
                }}
                title={soundEnabled ? n.soundOnLabel : n.soundOffLabel}
                aria-label={soundEnabled ? n.soundOnLabel : n.soundOffLabel}
              >
                {soundEnabled ? '🔊' : '🔇'}
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => void syncNotifications()}
              >
                ⟳
              </button>
              {unreadCount > 0 && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => void handleMarkAllRead()}
                  disabled={markingAllRead}
                >
                  {n.markAllRead}
                </button>
              )}
              {notifications.length > 5 && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setShowAllNotifications((prev) => !prev)}
                >
                  {showAllNotifications ? d.closeProject : `${d.filterAll} (${notifications.length})`}
                </button>
              )}
            </div>
          </div>

          {notifications.length === 0 ? (
            <div className="projects-empty">{n.empty}</div>
          ) : (
            <div className="emp-notify-list">
              {visibleNotifications.map((item) => {
                const isMission = item.type === 'MissionAssigned'
                const isTaskComment = item.type === 'TaskComment'
                const isReportApproved = item.type === 'ReportApproved'
                const isDailyReminder = item.type === 'DailyReportReminder'
                const itemName = item.itemTitle || item.title
                const localizedTitle = isMission
                  ? n.missionTitle
                  : isReportApproved
                    ? n.reportApprovedTitle
                    : isDailyReminder
                      ? n.dailyReportReminderTitle
                      : isTaskComment
                        ? item.title || n.taskCommentTitle
                        : n.taskTitle
                const localizedLine = isMission ? n.missionBodyTemplate : n.taskBodyTemplate
                const contextLabel = isMission ? n.locationContext : n.projectContext
                const actionLabel = isMission ? n.openMissionAction : n.openTaskAction
                const isUrgentComment =
                  isTaskComment && (item.title.includes('أولوية قصوى') || item.title.includes('عاجل'))
                const pillClass = isMission
                  ? 'mission'
                  : isReportApproved
                    ? 'completed'
                    : isDailyReminder
                      ? 'reminder'
                      : isUrgentComment
                        ? 'urgent'
                        : isTaskComment
                          ? 'comment'
                          : 'task'
                const pillLabel = isMission
                  ? t.navMissions
                  : isReportApproved
                    ? n.reportApprovedPill
                    : isDailyReminder
                      ? n.dailyReportReminderPill
                      : isUrgentComment
                        ? n.taskCommentUrgentPill
                        : isTaskComment
                          ? n.taskCommentPill
                          : d.taskLabel

                return (
                  <article
                    key={item.id}
                    className={`emp-notify-card ${item.isRead ? 'read' : 'unread'} ${
                      isUrgentComment ? 'urgent' : isDailyReminder ? 'reminder' : ''
                    }`}
                  >
                    <div className="emp-notify-card-main">
                      <div className="emp-notify-card-top">
                        <span className={`emp-notify-type-pill ${pillClass}`}>{pillLabel}</span>
                        {!item.isRead && <span className="emp-notify-unread-dot">{n.unreadLabel}</span>}
                        <span className="emp-notify-time">{formatDate(item.createdAtUtc, true)}</span>
                      </div>

                      <h3>{localizedTitle}</h3>
                      {isTaskComment || isReportApproved || isDailyReminder ? (
                        <p className="emp-notify-message">{item.message}</p>
                      ) : (
                        <p className="emp-notify-message">
                          {localizedLine} <strong>{itemName}</strong>
                        </p>
                      )}

                      <div className="emp-notify-meta">
                        {item.contextName && (
                          <span>
                            {contextLabel} <strong>{item.contextName}</strong>
                          </span>
                        )}
                        {item.createdByName && (
                          <span>
                            {n.byLabel} <strong>{item.createdByName}</strong>
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="emp-notify-card-actions">
                      <button
                        type="button"
                        className="primary-btn emp-notify-open-btn"
                        onClick={() => void handleOpenNotificationTarget(item)}
                      >
                        {actionLabel}
                      </button>
                      {!item.isRead && (
                        <button
                          type="button"
                          className="table-btn"
                          disabled={busyNotificationId === item.id}
                          onClick={() => void handleMarkNotificationRead(item)}
                        >
                          {n.markRead}
                        </button>
                      )}
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </section>

        <section className="stats-grid">
          <article className="stat-card">
            <span>{d.myProjectsCount}</span>
            <strong>{projects.length}</strong>
          </article>
          <article className="stat-card">
            <span>{d.myTasksTitle}</span>
            <strong>{myTasks.length}</strong>
          </article>
          <article className="stat-card">
            <span>{d.taskStatusInProgress}</span>
            <strong>{allMyTasks.filter(({ task }) => task.status === 'InProgress').length}</strong>
          </article>
          <article className="stat-card">
            <span>{d.taskStatusDone}</span>
            <strong>{allMyTasks.filter(({ task }) => task.status === 'Done').length}</strong>
          </article>
        </section>

        <section className="users-panel projects-panel">
          <div className="panel-header">
            <div>
              <h2>{d.employeeProjectsTitle}</h2>
              <p>{d.employeeProjectsSubtitle}</p>
            </div>
          </div>

          <div className="panel-toolbar">
            <input
              type="search"
              className="search-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={d.projectSearchPlaceholder}
            />
            <div className="filter-pills">
              <button
                type="button"
                className={`filter-pill ${projectView === 'current' ? 'active' : ''}`}
                onClick={() => setProjectView('current')}
              >
                {d.projectViewCurrent}
              </button>
              <button
                type="button"
                className={`filter-pill ${projectView === 'completed' ? 'active' : ''}`}
                onClick={() => setProjectView('completed')}
              >
                {d.projectViewCompleted}
              </button>
            </div>
          </div>

          {error && (
            <div className="alert-error">
              <span>{error}</span>
              <button type="button" className="alert-action" onClick={loadProjects}>
                ⟳
              </button>
            </div>
          )}

          {loading ? (
            <div className="projects-empty">...</div>
          ) : filteredProjects.length === 0 ? (
            <div className="projects-empty">{d.employeeProjectsEmpty}</div>
          ) : (
            <div className="projects-grid">
              {filteredProjects.map((project) => (
                <article key={project.id} className="project-card">
                  <div className="project-card-head">
                    <h3>{project.name}</h3>
                    <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
                      {project.isApproved === false && (
                        <span className="report-approval-badge pending">
                          ⏳ {d.pendingApprovalBadge}
                        </span>
                      )}
                      <span className={`project-status ${project.status.toLowerCase()}`}>
                        {statusLabel(project.status)}
                      </span>
                    </div>
                  </div>
                  {project.description && <p className="project-desc">{project.description}</p>}
                  <div className="project-meta">
                    <div className="project-meta-item">
                      <span>{d.projectDept}</span>
                      <strong>{project.department || '-'}</strong>
                    </div>
                    <div className="project-meta-item">
                      <span>{d.projectLocation}</span>
                      <strong>{project.location || d.projectNoLocation}</strong>
                    </div>
                    <div className="project-meta-item">
                      <span>{d.projectStart}</span>
                      <strong>{formatDate(project.startDate)}</strong>
                    </div>
                    <div className="project-meta-item">
                      <span>{d.projectDelivery}</span>
                      <strong>{formatDate(project.deliveryDate)}</strong>
                    </div>
                  </div>
                  <footer className="project-footer">
                    <span>
                      {taskRows(project).length} {d.taskCount}
                    </span>
                    <button
                      type="button"
                      className="table-btn"
                      onClick={() => setOpenProjectId(project.id)}
                    >
                      {d.openProject}
                    </button>
                  </footer>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="users-panel">
          <div className="panel-header">
            <div>
              <h2>{d.myTasksTitle}</h2>
              <p>{d.myTasksSubtitle}</p>
            </div>
            <div className="tasks-section-actions">
              <div className="filter-pills">
                <button
                  type="button"
                  className={`filter-pill ${taskView === 'current' ? 'active' : ''}`}
                  onClick={() => setTaskView('current')}
                >
                  {d.projectViewCurrent}
                </button>
                <button
                  type="button"
                  className={`filter-pill ${taskView === 'completed' ? 'active' : ''}`}
                  onClick={() => setTaskView('completed')}
                >
                  {d.projectViewCompleted}
                </button>
              </div>
              <span className="task-total-badge">{myTasks.length}</span>
            </div>
          </div>
          {myTasks.length === 0 ? (
            <div className="projects-empty">{taskView === 'completed' ? ((d as Record<string, string>).noCompletedTasks ?? d.myTasksEmpty) : d.myTasksEmpty}</div>
          ) : (
            <div className="my-task-grid">
              {myTasks.map(({ task, project }) => (
                <article key={task.id} className="my-task-card">
                  <div className="my-task-head">
                    <strong>{task.title}</strong>
                    <span className={`task-status-badge ${task.status.toLowerCase()}`}>
                      {statusLabel(task.status)}
                    </span>
                  </div>
                  <span className="my-task-project">{project.name}</span>
                  {task.description && <p>{task.description}</p>}
                  <div className="my-task-dates">
                    <span>
                      {d.taskStartDate}: {formatDate(task.startDate)}
                    </span>
                    <span>
                      {d.taskDeliveryDate}: {formatDate(task.deliveryDate)}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="ghost-btn home-link-btn"
                    onClick={() => void handleOpenTask(project.id, task)}
                    disabled={openingTaskId === task.id}
                  >
                    {openingTaskId === task.id ? '...' : d.openTask}
                  </button>
                </article>
              ))}
            </div>
          )}
        </section>
      </main>

      {openProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card project-detail-modal">
            <div className="project-detail-head">
              <div>
                <p className="welcome-eyebrow">{d.employeeProjectsTitle}</p>
                <h3>{openProject.name}</h3>
              </div>
              <div className="project-detail-head-actions">
                {openProject.isApproved === false && (
                  <span className="report-approval-badge pending">
                    ⏳ {d.pendingApprovalBadge}
                  </span>
                )}
                <span className={`project-status ${openProject.status.toLowerCase()}`}>
                  {statusLabel(openProject.status)}
                </span>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setOpenProjectId(null)}
                >
                  {d.closeProject}
                </button>
              </div>
            </div>

            {openProject.description && (
              <p className="project-detail-desc">{openProject.description}</p>
            )}

            <div className="project-detail-meta">
              <div className="project-meta-item">
                <span>{d.projectDept}</span>
                <strong>{openProject.department || '-'}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectLocation}</span>
                <strong>{openProject.location || d.projectNoLocation}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectStart}</span>
                <strong>{formatDate(openProject.startDate)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectDelivery}</span>
                <strong>{formatDate(openProject.deliveryDate)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectAddedBy}</span>
                <strong>{openProject.createdByName || '-'}</strong>
              </div>
            </div>

            <div className="project-employees">
              <span className="project-employees-label">{d.projectEmployees}</span>
              <div className="project-employee-chips">
                {openProject.employees.map((employee) => (
                  <span key={employee.id} className="project-employee-chip">
                    {employee.fullName}
                    {employee.id === user.id ? ` (${d.youBadge})` : ''}
                  </span>
                ))}
              </div>
            </div>

            <div className="tasks-section-head">
              <div>
                <h4>{d.myTasksTitle}</h4>
                <p>{d.myTasksSubtitle}</p>
              </div>
              <div className="tasks-section-actions">
                <span className="task-total-badge">{taskRows(openProject).length}</span>
              </div>
            </div>

            {taskRows(openProject).length === 0 ? (
              <p className="employee-task-empty">{taskView === 'completed' ? ((d as Record<string, string>).noCompletedTasks ?? d.myTasksEmpty) : d.myTasksEmpty}</p>
            ) : (
              <ul className="task-list">
                {taskRows(openProject).map((task) => (
                  <li key={task.id} className="task-item">
                    <div className="task-item-main">
                      <strong>{task.title}</strong>
                      {task.description && <p>{task.description}</p>}
                      <span className="task-dates">
                        {formatDate(task.startDate)} → {formatDate(task.deliveryDate)}
                      </span>
                    </div>
                    <div className="task-item-actions">
                      <span className={`task-status-badge ${task.status.toLowerCase()}`}>
                        {statusLabel(task.status)}
                      </span>
                      <button
                        type="button"
                        className="table-btn"
                        onClick={() => void handleOpenTask(openProject.id, task)}
                        disabled={openingTaskId === task.id}
                      >
                        {openingTaskId === task.id ? '...' : d.openTask}
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {openProject.files && openProject.files.length > 0 && (
              <div className="mission-files-box" style={{ marginTop: '16px' }}>
                <span className="mission-detail-label">
                  {d.projectFilesTitle} ({openProject.files.length})
                </span>
                <div className="mission-files-list">
                  {openProject.files.map((file) => (
                    <div key={file.id} className="mission-file-row">
                      <span>{file.fileName}</span>
                      <button
                        type="button"
                        className="table-btn"
                        onClick={() =>
                          void downloadProjectFileApi(
                            token,
                            openProject.id,
                            file.id,
                            file.fileName,
                          )
                        }
                      >
                        {t.missions.downloadFile}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {openTask && openTaskProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card project-detail-modal">
            <div className="project-detail-head">
              <div>
                <p className="welcome-eyebrow">{d.taskDetails}</p>
                <h3>{openTask.title}</h3>
              </div>
              <div className="project-detail-head-actions">
                <span className={`task-status-badge ${openTask.status.toLowerCase()}`}>
                  {statusLabel(openTask.status)}
                </span>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setOpenTaskId(null)
                    setTaskNotice(null)
                    setDailyReportError(null)
                  }}
                >
                  {d.closeProject}
                </button>
              </div>
            </div>
            {taskNotice && <div className="alert-success">{taskNotice}</div>}
            <div className="project-detail-meta">
              <div className="project-meta-item">
                <span>{d.projectsTitle}</span>
                <strong>{openTaskProject.name}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.taskStartDate}</span>
                <strong>{formatDate(openTask.startDate)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.taskDeliveryDate}</span>
                <strong>{formatDate(openTask.deliveryDate)}</strong>
              </div>
            </div>
            {openTask.description && <p className="project-detail-desc">{openTask.description}</p>}

            {(openTask.comments?.length ?? 0) > 0 && (
              <section className="task-comments-section emp-task-comments">
                <div className="task-comments-head">
                  <div>
                    <h4>{t.reports.taskCommentsTitle}</h4>
                  </div>
                  <span className="reports-count-badge">
                    {openTask.comments.length} {t.reports.taskCommentsCount}
                  </span>
                </div>
                <ul className="task-comment-list">
                  {openTask.comments.map((comment) => {
                    const pLabel =
                      comment.priority === 'Urgent'
                        ? t.reports.taskCommentPriorityUrgent
                        : comment.priority === 'High'
                          ? t.reports.taskCommentPriorityHigh
                          : t.reports.taskCommentPriorityNormal
                    return (
                      <li
                        key={comment.id}
                        className={`task-comment-item priority-${comment.priority.toLowerCase()}`}
                      >
                        <div className="task-comment-item-head">
                          <span
                            className={`task-comment-priority-badge ${comment.priority.toLowerCase()}`}
                          >
                            {pLabel}
                          </span>
                          <strong>{comment.authorName}</strong>
                          <span className="task-comment-time">
                            {formatDate(comment.createdAtUtc, true)}
                          </span>
                        </div>
                        <p>{comment.content}</p>
                      </li>
                    )
                  })}
                </ul>
              </section>
            )}

            <section className="daily-report-section">
              <div className="daily-report-head">
                <div>
                  <p className="welcome-eyebrow">{d.dailyReportTitle}</p>
                  <p className="daily-report-subtitle">{d.dailyReportSubtitle}</p>
                </div>
                <div className="daily-report-current">
                  <span>{d.taskProgress}</span>
                  <strong>{openTask.completionPercent ?? 0}%</strong>
                </div>
              </div>

              <form
                className="daily-report-form"
                onSubmit={(event) => {
                  event.preventDefault()
                  void handleSaveDailyReport()
                }}
              >
                <div className="modal-row-2">
                  <label>
                    <span>{d.dailyReportDate}</span>
                    <input
                      type="date"
                      value={dailyReportDate}
                      onChange={(event) => setDailyReportDate(event.target.value)}
                    />
                  </label>
                  <label>
                    <span>{d.dailyReportPercent}</span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={dailyReportPercent}
                      onChange={(event) => setDailyReportPercent(Number(event.target.value))}
                    />
                  </label>
                </div>
                <label>
                  <span>{d.dailyReportSummary}</span>
                  <textarea
                    rows={3}
                    value={dailyReportSummary}
                    placeholder={d.dailyReportSummaryPlaceholder}
                    onChange={(event) => setDailyReportSummary(event.target.value)}
                  />
                </label>
                {dailyReportError && <div className="alert-error">{dailyReportError}</div>}
                <div className="daily-report-actions">
                  <button type="submit" className="primary-btn" disabled={savingDailyReport}>
                    {savingDailyReport ? d.dailyReportSaving : d.dailyReportSubmit}
                  </button>
                </div>
              </form>

              <div className="daily-report-history">
                <h4>{d.dailyReportHistory}</h4>
                {openTaskReports.length === 0 ? (
                  <p className="missions-muted-empty">{d.dailyReportEmpty}</p>
                ) : (
                  <ul className="daily-report-list">
                    {openTaskReports.map((report) => (
                      <li key={report.id}>
                        <div className="daily-report-row-head">
                          <strong>{formatDate(report.reportDate)}</strong>
                          <div className="daily-report-head-badges">
                            {report.completionPercent >= 100 && (
                              <span
                                className={`report-approval-badge ${
                                  report.isApproved ? 'approved' : 'pending'
                                }`}
                              >
                                {report.isApproved
                                  ? `✓ ${t.reports.reportApprovalApproved}`
                                  : `⏳ ${t.reports.reportApprovalPending}`}
                              </span>
                            )}
                            <span className="daily-report-percent">{report.completionPercent}%</span>
                          </div>
                        </div>
                        <span className="daily-report-user" dir="ltr">
                          @{report.userName}
                        </span>
                        <p>{report.summary}</p>
                        {report.completionPercent >= 100 && report.isApproved && report.approvedByName && (
                          <small className="daily-report-approved-meta">
                            {t.reports.reportApprovedByLabel} {report.approvedByName}
                            {report.approvedAtUtc
                              ? ` · ${formatDate(report.approvedAtUtc, true)}`
                              : ''}
                          </small>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          </div>
        </div>
      )}

      {openMission && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card project-detail-modal">
            <div className="project-detail-head">
              <div>
                <p className="welcome-eyebrow">{m.missionDetails}</p>
                <h3>{openMission.title}</h3>
              </div>
              <div className="project-detail-head-actions">
                <span className={`mission-status-badge status-${openMission.status.toLowerCase()}`}>
                  {m.statusLabels[openMission.status]}
                </span>
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setOpenMission(null)
                    setMissionModalError(null)
                  }}
                >
                  {d.closeProject}
                </button>
              </div>
            </div>

            {missionModalError && <div className="alert-error">{missionModalError}</div>}
            {missionModalNotice && <div className="alert-success">{missionModalNotice}</div>}

            {missionModalLoading ? (
              <p className="missions-muted-empty">{m.loadingMissions}</p>
            ) : (
              <>
                <div className="project-detail-meta">
                  <div className="project-meta-item">
                    <span>{m.labelLocation}</span>
                    <strong>{openMission.location || '-'}</strong>
                  </div>
                  <div className="project-meta-item">
                    <span>{m.labelTime}</span>
                    <strong>{formatDate(openMission.scheduledAt, true)}</strong>
                  </div>
                  {openMission.projectName && (
                    <div className="project-meta-item">
                      <span>{m.labelProject}</span>
                      <strong>{openMission.projectName}</strong>
                    </div>
                  )}
                  <div className="project-meta-item">
                    <span>{m.labelClient}</span>
                    <strong>{openMission.clientName || '—'}</strong>
                  </div>
                  <div className="project-meta-item">
                    <span>{m.labelContact}</span>
                    <div className="mission-contact-actions">
                      <strong dir="auto">{openMission.clientContact || '—'}</strong>
                      <div className="mission-contact-links">
                        {openMission.clientContact && (
                          <button
                            type="button"
                            className="table-btn"
                            onClick={() => void handleCopyModalContact(openMission.clientContact)}
                          >
                            {copiedMissionContact ? m.copiedContact : m.copyContact}
                          </button>
                        )}
                        <button
                          type="button"
                          className="table-btn"
                          onClick={() => {
                            setDraftClientName(openMission.clientName ?? '')
                            setDraftClientContact(openMission.clientContact ?? '')
                            setEditingClientContact((prev) => !prev)
                          }}
                        >
                          {m.editClientContactBtn}
                        </button>
                      </div>
                    </div>
                  </div>
                </div>

                {editingClientContact && (
                  <div className="mission-client-edit-box">
                    <div className="missions-form-grid">
                      <label className="missions-field">
                        <span>{m.fieldClientName}</span>
                        <input
                          type="text"
                          value={draftClientName}
                          placeholder={m.fieldClientNamePlaceholder}
                          onChange={(e) => setDraftClientName(e.target.value)}
                        />
                      </label>
                      <label className="missions-field">
                        <span>{m.fieldClientContact}</span>
                        <input
                          type="text"
                          value={draftClientContact}
                          placeholder={m.fieldClientContactPlaceholder}
                          onChange={(e) => setDraftClientContact(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="mission-brief-edit-actions">
                      <button
                        type="button"
                        className="ghost-btn"
                        disabled={savingClientContact}
                        onClick={() => setEditingClientContact(false)}
                      >
                        {d.modalCancel}
                      </button>
                      <button
                        type="button"
                        className="primary-btn emp-notify-open-btn"
                        disabled={savingClientContact}
                        onClick={() => void handleSaveModalClientContact()}
                      >
                        {savingClientContact ? m.savingClientContact : m.saveClientContactBtn}
                      </button>
                    </div>
                  </div>
                )}

                <div className="mission-brief-edit">
                  <span className="mission-detail-label">{m.missionNotesTitle}</span>
                  <textarea
                    rows={3}
                    className="missions-textarea"
                    value={missionDraftBrief}
                    placeholder={m.fieldBriefPlaceholder}
                    onChange={(e) => setMissionDraftBrief(e.target.value)}
                  />
                  <div className="mission-brief-edit-actions">
                    <button
                      type="button"
                      className="table-btn"
                      disabled={savingMissionBrief}
                      onClick={() => void handleSaveModalMissionBrief()}
                    >
                      {savingMissionBrief ? m.savingMissionNotes : m.saveMissionNotesBtn}
                    </button>
                  </div>
                </div>

                <div className="mission-tasks-box">
                  <span className="mission-detail-label">
                    {m.missionTasksTitle} ({openMission.tasks.length})
                  </span>
                  {openMission.tasks.length === 0 ? (
                    <span className="missions-no-files">{m.noMissionTasks}</span>
                  ) : (
                    <div className="mission-task-list">
                      {openMission.tasks.map((task) => (
                        <div
                          key={task.id}
                          className={`mission-task-row ${task.isCompleted ? 'done' : ''}`}
                        >
                          <label className="mission-task-check">
                            <input
                              type="checkbox"
                              checked={task.isCompleted}
                              disabled={togglingMissionTaskId === task.id}
                              onChange={(e) =>
                                void handleToggleModalMissionTask(task.id, e.target.checked)
                              }
                            />
                            <span>{task.title}</span>
                          </label>
                          {task.addedByName && (
                            <span className="mission-task-by">{task.addedByName}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="mission-task-add-row">
                    <input
                      type="text"
                      value={newMissionTaskTitle}
                      placeholder={m.missionTaskPlaceholder}
                      onChange={(e) => setNewMissionTaskTitle(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleAddModalMissionTask()
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="primary-btn emp-notify-open-btn"
                      disabled={addingMissionTask}
                      onClick={() => void handleAddModalMissionTask()}
                    >
                      {addingMissionTask ? m.addingMissionTask : m.addMissionTaskBtn}
                    </button>
                  </div>
                </div>

                <div className="mission-notes-box">
                  <span className="mission-detail-label">
                    {m.missionLogNotesTitle} ({openMission.notes.length})
                  </span>
                  {openMission.notes.length === 0 ? (
                    <span className="missions-no-files">{m.noMissionNotes}</span>
                  ) : (
                    <div className="mission-notes-list">
                      {openMission.notes.map((note) => (
                        <div key={note.id} className="mission-note-item">
                          <div className="mission-note-head">
                            <strong>{note.authorName || '-'}</strong>
                            <span>{formatDate(note.createdAtUtc, true)}</span>
                          </div>
                          <p>{note.content}</p>
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="mission-task-add-row">
                    <input
                      type="text"
                      value={newMissionNoteText}
                      placeholder={m.missionLogNotePlaceholder}
                      onChange={(e) => setNewMissionNoteText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void handleAddModalMissionNote()
                        }
                      }}
                    />
                    <button
                      type="button"
                      className="table-btn"
                      disabled={addingMissionNote}
                      onClick={() => void handleAddModalMissionNote()}
                    >
                      {addingMissionNote ? m.addingMissionNote : m.addMissionNoteBtn}
                    </button>
                  </div>
                </div>

                <div className="mission-files-footer">
                  <div className="mission-files-header">
                    <span className="mission-detail-label">
                      {m.labelFiles} ({openMission.files.length})
                    </span>
                    <div className="emp-notify-toolbar-actions">
                      <label className="ghost-btn missions-upload-inline">
                        <input
                          type="file"
                          multiple
                          className="missions-hidden-input"
                          disabled={uploadingMissionFiles}
                          onChange={(e) => {
                            void handleUploadModalMissionFiles(e.target.files)
                            e.target.value = ''
                          }}
                        />
                        {uploadingMissionFiles ? m.uploadingMoreFiles : m.attachMoreFiles}
                      </label>
                      <div className="mission-item-status-control">
                        <label>
                          <span>{m.updateStatusLabel}</span>
                          <select
                            value={openMission.status}
                            disabled={updatingMissionStatus || openMission.status === 'Cancelled'}
                            onChange={(e) =>
                              void handleUpdateModalMissionStatus(e.target.value as MissionStatus)
                            }
                          >
                            {openMission.status === 'Scheduled' && (
                              <option value="Scheduled" disabled>
                                {m.statusLabels.Scheduled}
                              </option>
                            )}
                            <option value="InProgress">{m.statusLabels.InProgress}</option>
                            <option value="Completed">{m.statusLabels.Completed}</option>
                          </select>
                        </label>
                      </div>
                    </div>
                  </div>

                  {openMission.files.length === 0 ? (
                    <span className="missions-no-files">{m.noFilesAttached}</span>
                  ) : (
                    <div className="missions-file-chips">
                      {openMission.files.map((file) => {
                        const busy = downloadingMissionFileId === file.id
                        return (
                          <button
                            key={file.id}
                            type="button"
                            className="missions-file-chip downloadable"
                            disabled={busy}
                            onClick={() =>
                              void handleDownloadModalMissionFile(
                                openMission.id,
                                file.id,
                                file.fileName,
                              )
                            }
                          >
                            <span>📎 {file.fileName}</span>
                            <small>{busy ? m.downloadingFile : m.downloadFile}</small>
                          </button>
                        )
                      })}
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
