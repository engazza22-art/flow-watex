import { AppTopbar } from './AppTopbar'
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { translateError, translations } from '../i18n/translations'
import {
  addMissionFilesApi,
  addMissionNoteApi,
  addMissionTaskApi,
  ApiError,
  convertMissionToProjectApi,
  createMissionApi,
  downloadMissionFileApi,
  fetchMissionsApi,
  fetchProjectsApi,
  fetchUsersApi,
  toggleMissionTaskApi,
  updateMissionClientContactApi,
  updateMissionStatusApi,
} from '../services/api'
import type {
  AppRoute,
  Language,
  Mission,
  MissionFile,
  MissionStatus,
  Project,
  UserProfile,
} from '../types/auth'

interface MissionsPageProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

const MISSION_STATUS_OPTIONS: MissionStatus[] = ['Scheduled', 'InProgress', 'Completed', 'Cancelled']

interface MissionFormState {
  employeeId: string
  projectId: string
  projectName: string
  title: string
  location: string
  scheduledAt: string
  clientName: string
  clientContact: string
  status: MissionStatus
  brief: string
  files: File[]
}

function defaultMissionTime(): string {
  const date = new Date(Date.now() + 24 * 60 * 60 * 1000)
  date.setMinutes(0, 0, 0)
  const pad = (value: number) => value.toString().padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
}

function emptyMissionForm(): MissionFormState {
  return {
    employeeId: '',
    projectId: '',
    projectName: '',
    title: '',
    location: '',
    scheduledAt: defaultMissionTime(),
    clientName: '',
    clientContact: '',
    status: 'Scheduled',
    brief: '',
    files: [],
  }
}

function formatDateTime(iso: string, lang: Language): string {
  try {
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso))
  } catch {
    return iso
  }
}

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function MissionsPage({
  lang,
  token,
  user,
  onToggleLang,
  onNavigate,
  onSignOut,
}: MissionsPageProps) {
  const t = translations[lang]
  const m = t.missions
  const isManagement = user?.role === 'Management'
  const signedIn = Boolean(token && user)

  const [missions, setMissions] = useState<Mission[]>([])
  const [users, setUsers] = useState<UserProfile[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [loadingMissions, setLoadingMissions] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(null)

  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState<MissionFormState>(emptyMissionForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const [filter, setFilter] = useState<'All' | 'Past' | 'Upcoming'>('All')
  const [search, setSearch] = useState('')
  const [uploadingMissionId, setUploadingMissionId] = useState<string | null>(null)
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null)
  const [copiedMissionId, setCopiedMissionId] = useState<string | null>(null)
  const [taskDrafts, setTaskDrafts] = useState<Record<string, string>>({})
  const [addingTaskMissionId, setAddingTaskMissionId] = useState<string | null>(null)
  const [togglingTaskId, setTogglingTaskId] = useState<string | null>(null)
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({})
  const [addingNoteMissionId, setAddingNoteMissionId] = useState<string | null>(null)
  const [editingClientMissionId, setEditingClientMissionId] = useState<string | null>(null)
  const [clientDrafts, setClientDrafts] = useState<
    Record<string, { clientName: string; clientContact: string }>
  >({})
  const [savingClientMissionId, setSavingClientMissionId] = useState<string | null>(null)
  const [convertingMissionId, setConvertingMissionId] = useState<string | null>(null)
  const [openMissionId, setOpenMissionId] = useState<string | null>(null)

  const fileInputRef = useRef<HTMLInputElement>(null)

  const openMission = useMemo(
    () => (openMissionId ? missions.find((row) => row.id === openMissionId) ?? null : null),
    [missions, openMissionId],
  )

  useEffect(() => {
    if (!openMissionId) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpenMissionId(null)
        setEditingClientMissionId(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [openMissionId])

  const showApiError = useCallback(
    (error: unknown) => {
      if (error instanceof ApiError && error.status === 401) {
        onSignOut()
        return
      }
      setFeedback({
        kind: 'error',
        text:
          error instanceof ApiError
            ? translateError(lang, error.code, error.accountRole, error.message)
            : t.errors.UNKNOWN,
      })
    },
    [lang, onSignOut, t.errors.UNKNOWN],
  )

  const loadMissions = useCallback(async () => {
    if (!token) return
    setLoadingMissions(true)
    setLoadError(null)
    try {
      const rows = await fetchMissionsApi(token)
      setMissions(rows)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        onSignOut()
        return
      }
      setLoadError(
        error instanceof ApiError
          ? translateError(lang, error.code, error.accountRole, error.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setLoadingMissions(false)
    }
  }, [lang, onSignOut, t.errors.UNKNOWN, token])

  useEffect(() => {
    void loadMissions()
  }, [loadMissions])

  useEffect(() => {
    const pendingId = sessionStorage.getItem('flow_open_mission_id')
    if (pendingId && missions.some((item) => item.id === pendingId)) {
      sessionStorage.removeItem('flow_open_mission_id')
      setOpenMissionId(pendingId)
    }
  }, [missions])

  useEffect(() => {
    const onOpenMissionEvent = (event: Event) => {
      const custom = event as CustomEvent<string>
      if (custom.detail) {
        sessionStorage.removeItem('flow_open_mission_id')
        setOpenMissionId(custom.detail)
      }
    }
    window.addEventListener('flow:open-mission', onOpenMissionEvent)
    return () => window.removeEventListener('flow:open-mission', onOpenMissionEvent)
  }, [])

  useEffect(() => {
    if (!token || !isManagement) return
    let active = true
    Promise.all([fetchUsersApi(token), fetchProjectsApi(token)])
      .then(([allUsers, allProjects]) => {
        if (active) {
          setUsers(allUsers)
          setProjects(allProjects)
        }
      })
      .catch((error) => {
        if (active) showApiError(error)
      })
    return () => {
      active = false
    }
  }, [isManagement, showApiError, token])

  const employeeOptions = useMemo(
    () => users.filter((u) => u.role === 'Employee' && u.isActive),
    [users],
  )

  const isPastMission = useCallback(
    (mission: Mission) =>
      mission.status === 'Completed' ||
      mission.status === 'Cancelled' ||
      new Date(mission.scheduledAt).getTime() < Date.now(),
    [],
  )

  const pastMissions = useMemo(
    () =>
      missions
        .filter(isPastMission)
        .sort((a, b) => new Date(b.scheduledAt).getTime() - new Date(a.scheduledAt).getTime())
        .slice(0, 4),
    [isPastMission, missions],
  )

  const kpis = useMemo(
    () => ({
      total: missions.length,
      past: missions.filter(isPastMission).length,
      upcoming: missions.filter((mission) => !isPastMission(mission)).length,
      files: missions.reduce((sum, mission) => sum + mission.files.length, 0),
    }),
    [isPastMission, missions],
  )

  const filteredMissions = useMemo(() => {
    const query = search.trim().toLowerCase()
    return missions.filter((mission) => {
      if (!isManagement) {
        if (mission.status !== 'Scheduled' && mission.status !== 'InProgress') {
          return false
        }
      } else {
        if (filter === 'Past' && !isPastMission(mission)) return false
        if (filter === 'Upcoming' && isPastMission(mission)) return false
      }
      if (!query) return true
      return [
        mission.title,
        mission.employeeName,
        mission.location,
        mission.clientName,
        mission.clientContact,
        mission.projectName,
        mission.brief,
      ]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(query))
    })
  }, [filter, isManagement, isPastMission, missions, search])

  const updateForm = (patch: Partial<MissionFormState>) => {
    setForm((prev) => ({ ...prev, ...patch }))
    setFormError(null)
  }

  const handleProjectChange = (projectId: string) => {
    const selected = projects.find((project) => project.id === projectId)
    setForm((prev) => ({
      ...prev,
      projectId,
      projectName: selected ? selected.name : '',
    }))
  }

  const handlePickFiles = (selected: FileList | null) => {
    if (!selected?.length) return
    updateForm({ files: [...form.files, ...Array.from(selected)] })
    if (fileInputRef.current) fileInputRef.current.value = ''
  }

  const removeFile = (index: number) => {
    updateForm({ files: form.files.filter((_, fileIndex) => fileIndex !== index) })
  }

  const resetForm = () => setForm(emptyMissionForm())

  const handleCreateMission = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!token) return

    if (!form.employeeId) {
      setFormError(m.validationSelectEmployee)
      return
    }
    if (!form.location.trim()) {
      setFormError(m.validationLocation)
      return
    }
    if (!form.scheduledAt) {
      setFormError(m.validationTime)
      return
    }
    if (!form.clientContact.trim()) {
      setFormError(m.validationContact)
      return
    }

    setFormError(null)
    setFeedback(null)
    setSubmitting(true)
    try {
      const created = await createMissionApi(token, {
        employeeId: form.employeeId,
        projectId: form.projectId || null,
        projectName: form.projectName,
        title: form.title,
        location: form.location,
        scheduledAt: form.scheduledAt,
        clientName: form.clientName,
        clientContact: form.clientContact,
        brief: form.brief,
        status: form.status,
        files: form.files,
      })
      setMissions((prev) => [created, ...prev])
      setFeedback({ kind: 'success', text: m.createdSuccess })
      resetForm()
    } catch (error) {
      showApiError(error)
    } finally {
      setSubmitting(false)
    }
  }

  const handleStatusChange = async (missionId: string, status: MissionStatus) => {
    if (!token) return
    setFeedback(null)
    try {
      const updated = await updateMissionStatusApi(token, missionId, status)
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setFeedback({ kind: 'success', text: m.statusUpdatedSuccess })
    } catch (error) {
      showApiError(error)
    }
  }

  const handleAttachFiles = async (missionId: string, files: File[]) => {
    if (!token || files.length === 0) return
    setUploadingMissionId(missionId)
    setFeedback(null)
    try {
      const updated = await addMissionFilesApi(token, missionId, files)
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setFeedback({ kind: 'success', text: m.filesAddedSuccess })
    } catch (error) {
      showApiError(error)
    } finally {
      setUploadingMissionId(null)
    }
  }

  const handleDownload = async (file: MissionFile, missionId: string) => {
    if (!token) return
    setDownloadingFileId(file.id)
    try {
      await downloadMissionFileApi(token, missionId, file.id, file.fileName)
    } catch (error) {
      showApiError(error)
    } finally {
      setDownloadingFileId(null)
    }
  }

  const handleCopyContact = async (missionId: string, contact: string) => {
    try {
      await navigator.clipboard.writeText(contact)
      setCopiedMissionId(missionId)
    } catch {
      setCopiedMissionId(null)
    }
  }

  const handleAddMissionTask = async (missionId: string) => {
    if (!token) return
    const title = (taskDrafts[missionId] ?? '').trim()
    if (!title) {
      setFeedback({ kind: 'error', text: t.errors.MISSION_TASK_TITLE_REQUIRED })
      return
    }
    setAddingTaskMissionId(missionId)
    setFeedback(null)
    try {
      const updated = await addMissionTaskApi(token, missionId, title)
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setTaskDrafts((prev) => ({ ...prev, [missionId]: '' }))
      setFeedback({ kind: 'success', text: m.missionTaskAdded })
    } catch (error) {
      showApiError(error)
    } finally {
      setAddingTaskMissionId(null)
    }
  }

  const handleToggleMissionTask = async (
    missionId: string,
    taskId: string,
    isCompleted: boolean,
  ) => {
    if (!token) return
    setTogglingTaskId(taskId)
    setFeedback(null)
    try {
      const updated = await toggleMissionTaskApi(token, missionId, taskId, isCompleted)
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
    } catch (error) {
      showApiError(error)
    } finally {
      setTogglingTaskId(null)
    }
  }

  const handleAddMissionNote = async (missionId: string) => {
    if (!token) return
    const content = (noteDrafts[missionId] ?? '').trim()
    if (!content) {
      setFeedback({ kind: 'error', text: t.errors.MISSION_NOTE_REQUIRED })
      return
    }
    setAddingNoteMissionId(missionId)
    setFeedback(null)
    try {
      const updated = await addMissionNoteApi(token, missionId, content)
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setNoteDrafts((prev) => ({ ...prev, [missionId]: '' }))
      setFeedback({ kind: 'success', text: m.missionNoteAdded })
    } catch (error) {
      showApiError(error)
    } finally {
      setAddingNoteMissionId(null)
    }
  }

  const handleToggleClientEdit = (mission: Mission) => {
    if (editingClientMissionId === mission.id) {
      setEditingClientMissionId(null)
      return
    }
    setClientDrafts((prev) => ({
      ...prev,
      [mission.id]: {
        clientName: mission.clientName ?? '',
        clientContact: mission.clientContact ?? '',
      },
    }))
    setEditingClientMissionId(mission.id)
  }

  const handleSaveClientContact = async (missionId: string) => {
    if (!token) return
    const draft = clientDrafts[missionId]
    const trimmedContact = (draft?.clientContact ?? '').trim()
    if (!trimmedContact) {
      setFeedback({ kind: 'error', text: m.validationContact })
      return
    }
    setSavingClientMissionId(missionId)
    setFeedback(null)
    try {
      const updated = await updateMissionClientContactApi(
        token,
        missionId,
        draft?.clientName ?? '',
        trimmedContact,
      )
      setMissions((prev) => prev.map((row) => (row.id === updated.id ? updated : row)))
      setEditingClientMissionId(null)
      setFeedback({ kind: 'success', text: m.clientContactSaved })
    } catch (error) {
      showApiError(error)
    } finally {
      setSavingClientMissionId(null)
    }
  }

  const handleConvertToProject = async (missionId: string) => {
    if (!token) return
    setConvertingMissionId(missionId)
    setFeedback(null)
    try {
      const { mission: updatedMission } = await convertMissionToProjectApi(token, missionId)
      setMissions((prev) =>
        prev.map((row) => (row.id === updatedMission.id ? updatedMission : row)),
      )
      setFeedback({ kind: 'success', text: m.convertedToProjectSuccess })
    } catch (error) {
      showApiError(error)
    } finally {
      setConvertingMissionId(null)
    }
  }

  const statusLabel = (status: MissionStatus) => m.statusLabels[status]

  const renderFiles = (mission: Mission) => {
    if (mission.files.length === 0) {
      return <p className="missions-no-files">{m.noFilesAttached}</p>
    }
    return (
      <div className="missions-file-chips">
        {mission.files.map((file) => (
          <button
            key={file.id}
            type="button"
            className="missions-file-chip downloadable"
            onClick={() => void handleDownload(file, mission.id)}
            title={m.downloadFile}
          >
            <span>📎 {file.fileName}</span>
            <small>{formatFileSize(file.sizeBytes)}</small>
            <small>{downloadingFileId === file.id ? m.downloadingFile : m.downloadFile}</small>
          </button>
        ))}
      </div>
    )
  }

  const renderCompactMissionCard = (mission: Mission) => (
    <button
      type="button"
      className="mission-compact-card"
      key={mission.id}
      onClick={() => {
        setEditingClientMissionId(null)
        setOpenMissionId(mission.id)
      }}
    >
      <div className="mission-compact-head">
        <h3>{mission.title}</h3>
        <span className={`mission-status-badge status-${mission.status.toLowerCase()}`}>
          {statusLabel(mission.status)}
        </span>
      </div>

      <div className="mission-compact-meta">
        <div className="mission-compact-row">
          <span className="mission-detail-label">{m.labelEmployee}</span>
          <strong>{mission.employeeName}</strong>
        </div>
        <div className="mission-compact-row">
          <span className="mission-detail-label">{m.labelLocation}</span>
          <strong>{mission.location}</strong>
        </div>
        <div className="mission-compact-row">
          <span className="mission-detail-label">{m.labelTime}</span>
          <strong>{formatDateTime(mission.scheduledAt, lang)}</strong>
        </div>
        <div className="mission-compact-row">
          <span className="mission-detail-label">{m.labelContact}</span>
          <strong dir="auto">{mission.clientContact}</strong>
        </div>
      </div>

      <div className="mission-compact-foot">
        <span className="mission-compact-open-hint">{m.openMissionDetails}</span>
      </div>
    </button>
  )

  const renderMissionDetailModal = (mission: Mission) => (
    <div
      className="modal-backdrop mission-detail-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mission.title}
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          setOpenMissionId(null)
          setEditingClientMissionId(null)
        }
      }}
    >
      <article className="modal-card mission-detail-modal">
        <div className="mission-item-head">
          <div className="mission-item-title-wrap">
            <div className="mission-item-badges">
              <span className={`mission-status-badge status-${mission.status.toLowerCase()}`}>
                {statusLabel(mission.status)}
              </span>
              {mission.projectName && (
                <span className="mission-project-pill">{mission.projectName}</span>
              )}
            </div>
            <h3>{mission.title}</h3>
            <span className="missions-brief-date">
              {formatDateTime(mission.scheduledAt, lang)}
            </span>
          </div>

          <div className="mission-detail-modal-actions">
            {(isManagement || mission.status === 'Scheduled' || mission.status === 'InProgress') && (
              <div className="mission-item-status-control">
                <label>
                  {m.updateStatusLabel}
                  <select
                    value={mission.status}
                    onChange={(event) =>
                      void handleStatusChange(mission.id, event.target.value as MissionStatus)
                    }
                  >
                    {isManagement ? (
                      MISSION_STATUS_OPTIONS.map((status) => (
                        <option key={status} value={status}>
                          {statusLabel(status)}
                        </option>
                      ))
                    ) : (
                      <>
                        {mission.status === 'Scheduled' && (
                          <option value="Scheduled" disabled>
                            {statusLabel('Scheduled')}
                          </option>
                        )}
                        <option value="InProgress">{statusLabel('InProgress')}</option>
                        <option value="Completed">{statusLabel('Completed')}</option>
                      </>
                    )}
                  </select>
                </label>
              </div>
            )}
            <button
              type="button"
              className="ghost-btn"
              onClick={() => {
                setOpenMissionId(null)
                setEditingClientMissionId(null)
              }}
            >
              {m.closeMissionDetails}
            </button>
          </div>
        </div>

        <div className="mission-item-details-grid">
          <div className="mission-detail-cell">
            <span className="mission-detail-label">{m.labelEmployee}</span>
            <strong>
              {mission.employeeName}
              {mission.employeeDepartment && (
                <span className="mission-dept"> ({mission.employeeDepartment})</span>
              )}
            </strong>
          </div>
          <div className="mission-detail-cell">
            <span className="mission-detail-label">{m.labelLocation}</span>
            <strong>{mission.location}</strong>
          </div>
          <div className="mission-detail-cell">
            <span className="mission-detail-label">{m.labelTime}</span>
            <strong>{formatDateTime(mission.scheduledAt, lang)}</strong>
          </div>
        </div>

        <div className="mission-contact-card">
          <div className="mission-contact-card-head">
            <span className="mission-detail-label">{m.contactSectionTitle}</span>
            <button
              type="button"
              className="table-btn"
              onClick={() => handleToggleClientEdit(mission)}
            >
              {m.editClientContactBtn}
            </button>
          </div>
          <div className="mission-contact-grid">
            <div className="mission-detail-cell">
              <span className="mission-detail-label">{m.labelClient}</span>
              <strong>{mission.clientName || '—'}</strong>
            </div>
            <div className="mission-detail-cell">
              <span className="mission-detail-label">{m.labelContact}</span>
              <div className="mission-contact-value-row">
                <strong dir="auto">{mission.clientContact || '—'}</strong>
                {mission.clientContact && (
                  <button
                    type="button"
                    className="table-btn"
                    onClick={() => void handleCopyContact(mission.id, mission.clientContact)}
                  >
                    {copiedMissionId === mission.id ? m.copiedContact : m.copyContact}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>

        {editingClientMissionId === mission.id && (
          <div className="mission-client-edit-box">
            <div className="missions-form-grid">
              <label className="missions-field">
                <span>{m.fieldClientName}</span>
                <input
                  type="text"
                  value={clientDrafts[mission.id]?.clientName ?? ''}
                  placeholder={m.fieldClientNamePlaceholder}
                  onChange={(event) =>
                    setClientDrafts((prev) => ({
                      ...prev,
                      [mission.id]: {
                        clientName: event.target.value,
                        clientContact: prev[mission.id]?.clientContact ?? '',
                      },
                    }))
                  }
                />
              </label>
              <label className="missions-field">
                <span>{m.fieldClientContact}</span>
                <input
                  type="text"
                  value={clientDrafts[mission.id]?.clientContact ?? ''}
                  placeholder={m.fieldClientContactPlaceholder}
                  onChange={(event) =>
                    setClientDrafts((prev) => ({
                      ...prev,
                      [mission.id]: {
                        clientName: prev[mission.id]?.clientName ?? '',
                        clientContact: event.target.value,
                      },
                    }))
                  }
                />
              </label>
            </div>
            <div className="mission-brief-edit-actions">
              <button
                type="button"
                className="ghost-btn"
                disabled={savingClientMissionId === mission.id}
                onClick={() => setEditingClientMissionId(null)}
              >
                {t.dashboard.modalCancel}
              </button>
              <button
                type="button"
                className="primary-btn emp-notify-open-btn"
                disabled={savingClientMissionId === mission.id}
                onClick={() => void handleSaveClientContact(mission.id)}
              >
                {savingClientMissionId === mission.id
                  ? m.savingClientContact
                  : m.saveClientContactBtn}
              </button>
            </div>
          </div>
        )}

        {mission.brief && (
          <div className="mission-brief-box">
            <span className="mission-detail-label">{m.labelBrief}</span>
            <p>{mission.brief}</p>
          </div>
        )}

        <div className="mission-tasks-box">
          <span className="mission-detail-label">
            {m.missionTasksTitle} ({mission.tasks.length})
          </span>
          {mission.tasks.length === 0 ? (
            <span className="missions-no-files">{m.noMissionTasks}</span>
          ) : (
            <div className="mission-task-list">
              {mission.tasks.map((task) => (
                <div
                  key={task.id}
                  className={`mission-task-row ${task.isCompleted ? 'done' : ''}`}
                >
                  <label className="mission-task-check">
                    <input
                      type="checkbox"
                      checked={task.isCompleted}
                      disabled={togglingTaskId === task.id}
                      onChange={(event) =>
                        void handleToggleMissionTask(mission.id, task.id, event.target.checked)
                      }
                    />
                    <span>{task.title}</span>
                  </label>
                </div>
              ))}
            </div>
          )}
          <div className="mission-task-add-row">
            <input
              type="text"
              value={taskDrafts[mission.id] ?? ''}
              placeholder={m.missionTaskPlaceholder}
              onChange={(event) =>
                setTaskDrafts((prev) => ({ ...prev, [mission.id]: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleAddMissionTask(mission.id)
                }
              }}
            />
            <button
              type="button"
              className="table-btn"
              disabled={addingTaskMissionId === mission.id}
              onClick={() => void handleAddMissionTask(mission.id)}
            >
              {addingTaskMissionId === mission.id ? m.addingMissionTask : m.addMissionTaskBtn}
            </button>
          </div>
        </div>

        <div className="mission-notes-box">
          <span className="mission-detail-label">
            {m.missionLogNotesTitle} ({mission.notes.length})
          </span>
          {mission.notes.length === 0 ? (
            <span className="missions-no-files">{m.noMissionNotes}</span>
          ) : (
            <div className="mission-notes-list">
              {mission.notes.map((note) => (
                <div key={note.id} className="mission-note-item">
                  <div className="mission-note-head">
                    <strong>{note.authorName || '-'}</strong>
                    <span>{formatDateTime(note.createdAtUtc, lang)}</span>
                  </div>
                  <p>{note.content}</p>
                </div>
              ))}
            </div>
          )}
          <div className="mission-task-add-row">
            <input
              type="text"
              value={noteDrafts[mission.id] ?? ''}
              placeholder={m.missionLogNotePlaceholder}
              onChange={(event) =>
                setNoteDrafts((prev) => ({ ...prev, [mission.id]: event.target.value }))
              }
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  void handleAddMissionNote(mission.id)
                }
              }}
            />
            <button
              type="button"
              className="table-btn"
              disabled={addingNoteMissionId === mission.id}
              onClick={() => void handleAddMissionNote(mission.id)}
            >
              {addingNoteMissionId === mission.id ? m.addingMissionNote : m.addMissionNoteBtn}
            </button>
          </div>
        </div>

        <div className="mission-files-footer">
          <div className="mission-files-header">
            <span className="mission-detail-label">{m.labelFiles}</span>
            <>
              <input
                id={`mission-extra-files-${mission.id}`}
                type="file"
                multiple
                className="missions-hidden-input"
                onChange={(event) => {
                  void handleAttachFiles(mission.id, Array.from(event.target.files ?? []))
                  event.target.value = ''
                }}
              />
              <label
                htmlFor={`mission-extra-files-${mission.id}`}
                className="ghost-btn missions-upload-inline"
              >
                {uploadingMissionId === mission.id ? m.uploadingMoreFiles : m.attachMoreFiles}
              </label>
            </>
          </div>
          {renderFiles(mission)}
        </div>

        <div className="mission-modal-footer">
          {mission.projectName && (
            <span className="mission-project-tag">
              {m.linkedProjectLabel} {mission.projectName}
            </span>
          )}
          <button
            type="button"
            className="primary-btn"
            disabled={Boolean(mission.projectId) || convertingMissionId === mission.id}
            onClick={() => void handleConvertToProject(mission.id)}
          >
            {mission.projectId
              ? m.convertedToProjectBtn
              : convertingMissionId === mission.id
                ? m.convertingToProject
                : m.convertToProjectBtn}
          </button>
        </div>
      </article>
    </div>
  )

  return (
    <div className="dash-shell home-shell missions-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main home-main">
        <section className="home-hero missions-hero">
          <div className="reports-heading">
            <p className="welcome-eyebrow">{m.badge}</p>
            <h1>{m.title}</h1>
            <p className="home-hero-subtitle">
              {isManagement || !signedIn ? m.subtitle : m.employeeMissionsSubtitle}
            </p>
          </div>
          <div className="missions-hero-actions">
            {isManagement && (
              <button
                type="button"
                className="primary-btn"
                onClick={() => setShowForm((prev) => !prev)}
              >
                {showForm ? m.hideFormBtn : m.newMissionBtn}
              </button>
            )}
            <button type="button" className="ghost-btn" onClick={() => void loadMissions()}>
              {m.refreshBtn}
            </button>
          </div>
        </section>

        {feedback && <div className={`missions-alert ${feedback.kind}`}>{feedback.text}</div>}
        {loadError && <div className="missions-alert error">{loadError}</div>}

        {!signedIn ? (
          <section className="users-panel">
            <div className="reports-empty">
              <span className="reports-empty-icon missions-empty-icon" aria-hidden="true">
                ➤
              </span>
              <h2>{m.signInRequiredTitle}</h2>
              <p>{m.signInRequiredBody}</p>
              <div className="reports-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => onNavigate('dashboard')}
                >
                  {m.signInBtn}
                </button>
              </div>
            </div>
          </section>
        ) : (
          <>
            {isManagement && showForm && (
              <section className="users-panel">
                <div className="missions-section-head">
                  <div>
                    <h2>{m.formTitle}</h2>
                    <p className="missions-section-sub">{m.formSubtitle}</p>
                  </div>
                </div>

                <form className="missions-form" onSubmit={handleCreateMission}>
                  <div className="missions-form-grid">
                    <label className="missions-field">
                      <span>{m.fieldEmployee}</span>
                      <select
                        value={form.employeeId}
                        onChange={(event) => updateForm({ employeeId: event.target.value })}
                        required
                      >
                        <option value="">{m.selectEmployeePlaceholder}</option>
                        {employeeOptions.map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.fullName} — {employee.department}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldProject}</span>
                      <select
                        value={form.projectId}
                        onChange={(event) => handleProjectChange(event.target.value)}
                      >
                        <option value="">{m.noProjectOption}</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.name}
                          </option>
                        ))}
                      </select>
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldProjectName}</span>
                      <input
                        type="text"
                        value={form.projectName}
                        placeholder={m.fieldProjectNamePlaceholder}
                        onChange={(event) => updateForm({ projectName: event.target.value })}
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldTitle}</span>
                      <input
                        type="text"
                        value={form.title}
                        placeholder={m.fieldTitlePlaceholder}
                        onChange={(event) => updateForm({ title: event.target.value })}
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldLocation}</span>
                      <input
                        type="text"
                        value={form.location}
                        placeholder={m.fieldLocationPlaceholder}
                        onChange={(event) => updateForm({ location: event.target.value })}
                        required
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldScheduledAt}</span>
                      <input
                        type="datetime-local"
                        value={form.scheduledAt}
                        onChange={(event) => updateForm({ scheduledAt: event.target.value })}
                        required
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldClientName}</span>
                      <input
                        type="text"
                        value={form.clientName}
                        placeholder={m.fieldClientNamePlaceholder}
                        onChange={(event) => updateForm({ clientName: event.target.value })}
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldClientContact}</span>
                      <input
                        type="text"
                        value={form.clientContact}
                        placeholder={m.fieldClientContactPlaceholder}
                        onChange={(event) => updateForm({ clientContact: event.target.value })}
                        required
                      />
                    </label>

                    <label className="missions-field">
                      <span>{m.fieldStatus}</span>
                      <select
                        value={form.status}
                        onChange={(event) =>
                          updateForm({ status: event.target.value as MissionStatus })
                        }
                      >
                        {MISSION_STATUS_OPTIONS.map((status) => (
                          <option key={status} value={status}>
                            {statusLabel(status)}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>

                  <label className="missions-field">
                    <span>{m.fieldBrief}</span>
                    <textarea
                      className="missions-textarea"
                      value={form.brief}
                      placeholder={m.fieldBriefPlaceholder}
                      onChange={(event) => updateForm({ brief: event.target.value })}
                    />
                  </label>

                  <div className="missions-files-drop">
                    <div className="missions-files-drop-head">
                      <div>
                        <strong>{m.fieldFiles}</strong>
                        <p>{m.pickFilesHint}</p>
                      </div>
                      <label className="ghost-btn missions-upload-inline" htmlFor="mission-new-files">
                        {m.attachMoreFiles}
                      </label>
                      <input
                        ref={fileInputRef}
                        id="mission-new-files"
                        type="file"
                        multiple
                        className="missions-hidden-input"
                        onChange={(event) => handlePickFiles(event.target.files)}
                      />
                    </div>
                    {form.files.length > 0 && (
                      <div className="missions-selected-files">
                        <span className="missions-selected-count">
                          {m.selectedFilesCount} {form.files.length}
                        </span>
                        <div className="missions-file-chips">
                          {form.files.map((file, index) => (
                            <span className="missions-file-chip" key={`${file.name}-${index}`}>
                              📎 {file.name} <small>{formatFileSize(file.size)}</small>
                              <button
                                type="button"
                                className="missions-chip-remove"
                                onClick={() => removeFile(index)}
                                title={m.removeFile}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>

                  {formError && <div className="missions-alert error">{formError}</div>}

                  <div className="missions-form-footer">
                    <button
                      type="button"
                      className="ghost-btn"
                      onClick={() => {
                        resetForm()
                        setFormError(null)
                      }}
                    >
                      {m.hideFormBtn}
                    </button>
                    <button type="submit" className="primary-btn" disabled={submitting}>
                      {submitting ? m.submittingMission : m.submitMission}
                    </button>
                  </div>
                </form>
              </section>
            )}

            {isManagement && (
              <>
                <section className="missions-kpi-grid">
                  <div className="missions-kpi-card">
                    <span className="missions-kpi-label">{m.kpiTotal}</span>
                    <strong className="missions-kpi-value">{kpis.total}</strong>
                  </div>
                  <div className="missions-kpi-card past">
                    <span className="missions-kpi-label">{m.kpiPast}</span>
                    <strong className="missions-kpi-value">{kpis.past}</strong>
                  </div>
                  <div className="missions-kpi-card upcoming">
                    <span className="missions-kpi-label">{m.kpiUpcoming}</span>
                    <strong className="missions-kpi-value">{kpis.upcoming}</strong>
                  </div>
                  <div className="missions-kpi-card files">
                    <span className="missions-kpi-label">{m.kpiFiles}</span>
                    <strong className="missions-kpi-value">{kpis.files}</strong>
                  </div>
                </section>

                <section className="users-panel">
                  <div className="missions-section-head">
                    <div>
                      <h2>{m.pastBriefTitle}</h2>
                      <p className="missions-section-sub">{m.pastBriefSubtitle}</p>
                    </div>
                    <span className="missions-count-pill">{pastMissions.length}</span>
                  </div>

                  {pastMissions.length === 0 ? (
                    <p className="missions-muted-empty">{m.pastBriefEmpty}</p>
                  ) : (
                    <div className="missions-compact-grid">
                      {pastMissions.map(renderCompactMissionCard)}
                    </div>
                  )}
                </section>
              </>
            )}

            <section className="users-panel">
              <div className="missions-section-head">
                <div>
                  <h2>{m.allMissionsTitle}</h2>
                </div>
                <span className="missions-count-pill">{filteredMissions.length}</span>
              </div>

              <div className="missions-controls-row">
                {isManagement && (
                  <div className="missions-filter-tabs">
                    {(['All', 'Past', 'Upcoming'] as const).map((option) => (
                      <button
                        key={option}
                        type="button"
                        className={`missions-tab-btn ${filter === option ? 'active' : ''}`}
                        onClick={() => setFilter(option)}
                      >
                        {option === 'All' ? m.filterAll : option === 'Past' ? m.filterPast : m.filterUpcoming}
                      </button>
                    ))}
                  </div>
                )}
                <input
                  type="search"
                  className="missions-search-input"
                  placeholder={m.searchPlaceholder}
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </div>

              {loadingMissions ? (
                <p className="missions-muted-empty">{m.loadingMissions}</p>
              ) : filteredMissions.length === 0 ? (
                <p className="missions-muted-empty">
                  {isManagement ? m.emptyFiltered : m.employeeMissionsEmpty}
                </p>
              ) : (
                <div className="missions-compact-grid">
                  {filteredMissions.map(renderCompactMissionCard)}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {openMission && renderMissionDetailModal(openMission)}
    </div>
  )
}
