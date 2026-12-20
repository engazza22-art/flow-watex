import { AppTopbar } from './AppTopbar'
import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { translations, translateError } from '../i18n/translations'
import {
  ApiError,
  addProjectEmployeesApi,
  approveProjectApi,
  createTaskApi,
  deleteProjectApi,
  downloadProjectFileApi,
  fetchProjectsApi,
  fetchUsersApi,
  updateTaskAssigneesApi,
  updateTaskApi,
  updateTaskStatusApi,
} from '../services/api'
import type {
  AppRoute,
  JobTitle,
  Language,
  Project,
  ProjectStatus,
  ProjectTask,
  TaskStatus,
  UserProfile,
} from '../types/auth'

const TASK_STATUS_OPTIONS: TaskStatus[] = ['Todo', 'InProgress', 'Done']

interface DashboardProps {
  lang: Language
  token: string
  user: UserProfile
  onToggleLang: () => void
  onSignOut: () => void
  onNavigate: (route: AppRoute) => void
}

export function Dashboard({ lang, token, user, onToggleLang, onSignOut, onNavigate }: DashboardProps) {
  const t = translations[lang]
  const d = t.dashboard
  const isManagement = user.role === 'Management'

  const [users, setUsers] = useState<UserProfile[]>([])

  // Projects state
  const [projects, setProjects] = useState<Project[]>([])
  const [loadingProjects, setLoadingProjects] = useState(isManagement)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [projectFeedback, setProjectFeedback] = useState<string | null>(null)
  const [projectSearch, setProjectSearch] = useState('')
  const [projectView, setProjectView] = useState<'current' | 'completed'>('current')

  // Project details & tasks state
  const [openProjectId, setOpenProjectId] = useState<string | null>(null)
  const [taskEmployeeId, setTaskEmployeeId] = useState<string | null>(null)
  const [newTaskAssigneeIds, setNewTaskAssigneeIds] = useState<string[]>([])
  const [taskTitle, setTaskTitle] = useState('')
  const [taskDescription, setTaskDescription] = useState('')
  const [newTaskStartDate, setNewTaskStartDate] = useState('')
  const [newTaskDeliveryDate, setNewTaskDeliveryDate] = useState('')

  const [creatingTask, setCreatingTask] = useState(false)
  const [taskError, setTaskError] = useState<string | null>(null)
  const [taskFeedback, setTaskFeedback] = useState<string | null>(null)
  const [updatingTaskId, setUpdatingTaskId] = useState<string | null>(null)
  const [assignDrafts, setAssignDrafts] = useState<Record<string, string>>({})
  const [assigningTaskId, setAssigningTaskId] = useState<string | null>(null)
  const [approvingProjectId, setApprovingProjectId] = useState<string | null>(null)
  const [deletingProjectId, setDeletingProjectId] = useState<string | null>(null)
  const [editingTaskId, setEditingTaskId] = useState<string | null>(null)
  const [editTaskTitle, setEditTaskTitle] = useState('')
  const [editTaskDescription, setEditTaskDescription] = useState('')
  const [editTaskStartDate, setEditTaskStartDate] = useState('')
  const [editTaskDeliveryDate, setEditTaskDeliveryDate] = useState('')
  const [editTaskTransferTo, setEditTaskTransferTo] = useState('')
  const [savingTask, setSavingTask] = useState(false)

  // Add employees to an existing project
  const [showAddEmployees, setShowAddEmployees] = useState(false)
  const [newProjectEmployeeIds, setNewProjectEmployeeIds] = useState<string[]>([])
  const [addingEmployees, setAddingEmployees] = useState(false)
  const [addEmployeesError, setAddEmployeesError] = useState<string | null>(null)
  const [addEmployeesFeedback, setAddEmployeesFeedback] = useState<string | null>(null)

  const handleAssignTask = async (projectId: string, taskId: string) => {
    const selectedEmployeeId = assignDrafts[taskId]
    if (!selectedEmployeeId) return
    setAssigningTaskId(taskId)
    setTaskError(null)
    setTaskFeedback(null)
    try {
      const updatedTask = await updateTaskAssigneesApi(token, projectId, taskId, [
        selectedEmployeeId,
      ])
      setProjects((prev) =>
        prev.map((project) =>
          project.id === projectId
            ? {
                ...project,
                tasks: project.tasks.map((task) =>
                  task.id === taskId ? updatedTask : task,
                ),
              }
            : project,
        ),
      )
      setTaskFeedback(d.taskCreateSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setTaskError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setAssigningTaskId(null)
    }
  }

  const toDateTimeLocalInput = (iso: string | null) => {
    if (!iso) return ''
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return ''
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }

  const formatTaskDate = (iso: string | null) => {
    if (!iso) return d.projectNoDate
    return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }

  const openEditTask = (task: ProjectTask) => {
    setEditingTaskId(task.id)
    setEditTaskTitle(task.title)
    setEditTaskDescription(task.description ?? '')
    setEditTaskStartDate(toDateTimeLocalInput(task.startDate))
    setEditTaskDeliveryDate(toDateTimeLocalInput(task.deliveryDate))
    setEditTaskTransferTo('')
    setTaskError(null)
    setTaskFeedback(null)
  }

  const cancelEditTask = () => {
    setEditingTaskId(null)
    setEditTaskTitle('')
    setEditTaskDescription('')
    setEditTaskStartDate('')
    setEditTaskDeliveryDate('')
    setEditTaskTransferTo('')
  }

  const handleUpdateTask = async (
    event: FormEvent,
    projectId: string,
    task: ProjectTask,
    fromEmployeeId?: string,
  ) => {
    event.preventDefault()
    if (
      editTaskStartDate &&
      editTaskDeliveryDate &&
      editTaskDeliveryDate < editTaskStartDate
    ) {
      setTaskError(t.errors.INVALID_DATE_RANGE)
      return
    }
    setSavingTask(true)
    setTaskError(null)
    setTaskFeedback(null)
    try {
      let updated = await updateTaskApi(token, projectId, task.id, {
        title: editTaskTitle.trim(),
        description: editTaskDescription.trim(),
        startDate: editTaskStartDate || null,
        deliveryDate: editTaskDeliveryDate || null,
      })

      if (editTaskTransferTo && fromEmployeeId) {
        const currentAssigneeIds =
          task.assignees && task.assignees.length > 0
            ? task.assignees.map((a) => a.id)
            : task.employeeId
              ? [task.employeeId]
              : []
        const nextAssigneeIds = Array.from(
          new Set([
            ...currentAssigneeIds.filter((id) => id !== fromEmployeeId),
            editTaskTransferTo,
          ]),
        )
        updated = await updateTaskAssigneesApi(
          token,
          projectId,
          task.id,
          nextAssigneeIds,
        )
      }

      setProjects((prev) =>
        prev.map((project) =>
          project.id === projectId
            ? {
                ...project,
                tasks: project.tasks.map((item) =>
                  item.id === task.id ? updated : item,
                ),
              }
            : project,
        ),
      )
      cancelEditTask()
      setTaskFeedback(d.taskUpdateSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setTaskError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setSavingTask(false)
    }
  }

  const handleApproveProject = async (projectId: string) => {
    setApprovingProjectId(projectId)
    setTaskError(null)
    setTaskFeedback(null)
    try {
      const updated = await approveProjectApi(token, projectId)
      setProjects((prev) => prev.map((p) => (p.id === projectId ? updated : p)))
      setTaskFeedback(d.projectApprovedSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setTaskError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setApprovingProjectId(null)
    }
  }

  const handleDeleteProject = async (projectId: string) => {
    if (!window.confirm(d.deleteProjectConfirm)) {
      return
    }
    setDeletingProjectId(projectId)
    setProjectsError(null)
    setProjectFeedback(null)
    setTaskError(null)
    try {
      await deleteProjectApi(token, projectId)
      setProjects((prev) => prev.filter((p) => p.id !== projectId))
      if (openProjectId === projectId) {
        closeProjectDetails()
      }
      setProjectFeedback(d.projectDeletedSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      const message =
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN
      if (openProjectId === projectId) {
        setTaskError(message)
      } else {
        setProjectsError(message)
      }
    } finally {
      setDeletingProjectId(null)
    }
  }

  const projectStatusLabel = (status: ProjectStatus) => {
    switch (status) {
      case 'InProgress':
        return d.projectStatusInProgress
      case 'Completed':
        return d.projectStatusCompleted
      case 'OnHold':
        return d.projectStatusOnHold
      default:
        return d.projectStatusNew
    }
  }

  const taskStatusLabel = (status: TaskStatus) => {
    switch (status) {
      case 'InProgress':
        return d.taskStatusInProgress
      case 'Done':
        return d.taskStatusDone
      default:
        return d.taskStatusTodo
    }
  }

  const jobTitleLabel = (jobTitle: JobTitle | '') => {
    if (!jobTitle) return '-'
    return t.jobTitles[jobTitle]
  }

  const openProjectDetails = (project: Project) => {
    setOpenProjectId(project.id)
    setTaskEmployeeId(null)
    resetTaskForm()
    setTaskError(null)
    setTaskFeedback(null)
    setShowAddEmployees(false)
    setNewProjectEmployeeIds([])
    setAddEmployeesError(null)
    setAddEmployeesFeedback(null)
  }

  const closeProjectDetails = () => {
    setOpenProjectId(null)
    setTaskEmployeeId(null)
    resetTaskForm()
    setTaskError(null)
    setTaskFeedback(null)
    setShowAddEmployees(false)
    setNewProjectEmployeeIds([])
    setAddEmployeesError(null)
    setAddEmployeesFeedback(null)
  }

  useEffect(() => {
    const pendingProjectId = sessionStorage.getItem('flow_open_project_id')
    if (pendingProjectId) {
      const target = projects.find((project) => project.id === pendingProjectId)
      if (target) {
        sessionStorage.removeItem('flow_open_project_id')
        setOpenProjectId(target.id)
      }
    }
  }, [projects])

  useEffect(() => {
    const onOpenProject = (event: Event) => {
      const custom = event as CustomEvent<string>
      if (custom.detail) {
        sessionStorage.removeItem('flow_open_project_id')
        setOpenProjectId(custom.detail)
      }
    }
    window.addEventListener('flow:open-project', onOpenProject)
    return () => window.removeEventListener('flow:open-project', onOpenProject)
  }, [])

  const resetAddEmployeesForm = () => {
    setNewProjectEmployeeIds([])
    setAddEmployeesError(null)
  }

  const toggleNewProjectEmployee = (employeeId: string) => {
    setNewProjectEmployeeIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId],
    )
  }

  useEffect(() => {
    if (!isManagement) return
    let active = true
    fetchUsersApi(token)
      .then((list) => {
        if (active) {
          setUsers(list)
        }
      })
      .catch(() => {
        // Handled when opening project employee picker if needed
      })

    return () => {
      active = false
    }
  }, [isManagement, token])

  const loadProjects = useCallback(async () => {
    if (!isManagement) return
    setLoadingProjects(true)
    setProjectsError(null)
    try {
      const list = await fetchProjectsApi(token)
      setProjects(list)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setProjectsError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setLoadingProjects(false)
    }
  }, [isManagement, lang, onSignOut, t.errors.UNKNOWN, token])

  useEffect(() => {
    if (!isManagement) return
    let active = true
    fetchProjectsApi(token)
      .then((list) => {
        if (active) {
          setProjects(list)
          setProjectsError(null)
        }
      })
      .catch((err) => {
        if (!active) return
        if (err instanceof ApiError && err.status === 401) {
          onSignOut()
          return
        }
        setProjectsError(
          err instanceof ApiError
            ? translateError(lang, err.code, err.accountRole, err.message)
            : t.errors.UNKNOWN,
        )
      })
      .finally(() => {
        if (active) setLoadingProjects(false)
      })

    return () => {
      active = false
    }
  }, [isManagement, lang, onSignOut, t.errors.UNKNOWN, token])

  const projectStats = useMemo(() => {
    const total = projects.length
    const inProgress = projects.filter((p) => p.status === 'InProgress').length
    const completed = projects.filter((p) => p.status === 'Completed').length
    const onHold = projects.filter((p) => p.status === 'OnHold').length
    return { total, inProgress, completed, onHold }
  }, [projects])

  const filteredProjects = useMemo(() => {
    const q = projectSearch.trim().toLowerCase()
    return projects.filter((p) => {
      const isCompleted = p.status === 'Completed'
      if (projectView === 'completed' ? !isCompleted : isCompleted) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.employees.some((e) => e.fullName.toLowerCase().includes(q))
      )
    })
  }, [projectSearch, projectView, projects])


  const resetTaskForm = () => {
    setNewTaskAssigneeIds([])
    setTaskTitle('')
    setTaskDescription('')
    setNewTaskStartDate('')
    setNewTaskDeliveryDate('')
  }

  const toggleNewTaskAssignee = (employeeId: string) => {
    setNewTaskAssigneeIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId],
    )
  }

  const handleCreateTask = async (e: FormEvent, projectId: string, employeeId: string) => {
    e.preventDefault()
    setTaskError(null)
    setTaskFeedback(null)

    if (newTaskStartDate && newTaskDeliveryDate && newTaskDeliveryDate < newTaskStartDate) {
      setTaskError(t.errors.INVALID_DATE_RANGE)
      return
    }

    const assigneeIds = newTaskAssigneeIds.length > 0 ? newTaskAssigneeIds : [employeeId]
    setCreatingTask(true)
    try {
      const created = await createTaskApi(token, projectId, {
        title: taskTitle.trim(),
        description: taskDescription.trim(),
        status: 'Todo',
        employeeIds: assigneeIds,
        startDate: newTaskStartDate || null,
        deliveryDate: newTaskDeliveryDate || null,
      })
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId ? { ...p, tasks: [...p.tasks, created] } : p,
        ),
      )
      setTaskEmployeeId(null)
      resetTaskForm()
      setTaskFeedback(d.taskCreateSuccess)
    } catch (err) {
      setTaskError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setCreatingTask(false)
    }
  }

  const handleTaskStatusChange = async (
    projectId: string,
    task: ProjectTask,
    status: TaskStatus,
  ) => {
    setTaskError(null)
    setTaskFeedback(null)
    setUpdatingTaskId(task.id)
    try {
      const updated = await updateTaskStatusApi(token, projectId, task.id, status)
      setProjects((prev) =>
        prev.map((p) =>
          p.id === projectId
            ? { ...p, tasks: p.tasks.map((item) => (item.id === updated.id ? updated : item)) }
            : p,
        ),
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setTaskError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setUpdatingTaskId(null)
    }
  }

  const openProject = projects.find((p) => p.id === openProjectId) ?? null
  const assignableEmployees = openProject
    ? users.filter((u) => u.role === 'Employee' && u.isActive && !openProject.employees.some((e) => e.id === u.id))
    : []

  const handleAddProjectEmployees = async (e: FormEvent) => {
    e.preventDefault()
    if (!openProject || newProjectEmployeeIds.length === 0) return

    setAddEmployeesError(null)
    setAddEmployeesFeedback(null)
    setAddingEmployees(true)

    try {
      const updated = await addProjectEmployeesApi(token, openProject.id, {
        employeeIds: newProjectEmployeeIds,
      })
      setProjects((prev) => prev.map((p) => (p.id === updated.id ? updated : p)))
      setNewProjectEmployeeIds([])
      setShowAddEmployees(false)
      setAddEmployeesFeedback(d.addEmployeesSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setAddEmployeesError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setAddingEmployees(false)
    }
  }

  const formatProjectDate = (iso: string | null) => {
    if (!iso) return d.projectNoDate
    return new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
    })
  }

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
        {!isManagement ? (
          <section className="employee-notice-card">
            <div className="notice-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                <circle cx="12" cy="12" r="10" />
                <path d="M12 16v-4" />
                <path d="M12 8h.01" />
              </svg>
            </div>
            <div>
              <h2>{d.employeeNoticeTitle}</h2>
              <p>{d.employeeNoticeBody}</p>
            </div>
          </section>
        ) : (
          <>
            {/* Projects Panel */}
            <section className="users-panel projects-panel">
              <div className="panel-header">
                <div>
                  <h2>{d.projectsTitle}</h2>
                  <p>{d.projectsSubtitle}</p>
                </div>
                <button type="button" className="primary-btn" onClick={() => onNavigate('project-new')}>
                  {d.addProjectBtn}
                </button>
              </div>

              <div className="project-stats">
                <div className="project-stat">
                  <span>{d.projectStatsTotal}</span>
                  <strong>{projectStats.total}</strong>
                </div>
                <div className="project-stat">
                  <span>{d.projectStatsInProgress}</span>
                  <strong>{projectStats.inProgress}</strong>
                </div>
                <div className="project-stat">
                  <span>{d.projectStatsCompleted}</span>
                  <strong>{projectStats.completed}</strong>
                </div>
                <div className="project-stat">
                  <span>{d.projectStatsOnHold}</span>
                  <strong>{projectStats.onHold}</strong>
                </div>
              </div>

              <div className="panel-toolbar">
                <input
                  type="search"
                  className="search-input"
                  value={projectSearch}
                  onChange={(e) => setProjectSearch(e.target.value)}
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

              {projectFeedback && <div className="alert-success">{projectFeedback}</div>}
              {projectsError && (
                <div className="alert-error">
                  <span>{projectsError}</span>
                  <button type="button" className="alert-action" onClick={loadProjects}>
                    â†»
                  </button>
                </div>
              )}

              {loadingProjects ? (
                <div className="projects-empty">...</div>
              ) : filteredProjects.length === 0 ? (
                <div className="projects-empty">{d.projectsEmpty}</div>
              ) : (
                <div className="projects-grid">
                  {filteredProjects.map((project) => (
                    <article key={project.id} className="project-card">
                      <div className="project-row-main">
                        <div className="project-row-title">
                          <h3>{project.name}</h3>
                          {project.isApproved === false && (
                            <span className="report-approval-badge pending">
                              ⏳ {d.pendingApprovalBadge}
                            </span>
                          )}
                          <span className={`project-status ${project.status.toLowerCase()}`}>
                            {projectStatusLabel(project.status)}
                          </span>
                        </div>
                        <div className="project-row-meta">
                          {project.department && (
                            <span>
                              <strong>{d.projectDept}:</strong> {project.department}
                            </span>
                          )}
                          <span>
                            <strong>{d.projectLocation}:</strong>{' '}
                            {project.location || d.projectNoLocation}
                          </span>
                          <span>
                            <strong>{d.projectStart}:</strong>{' '}
                            {formatProjectDate(project.startDate)}
                          </span>
                          <span>
                            <strong>{d.projectDelivery}:</strong>{' '}
                            {formatProjectDate(project.deliveryDate)}
                          </span>
                          <span>
                            <strong>{project.tasks.length}</strong> {d.taskCount}
                          </span>
                          <span>
                            <strong>{d.projectEmployees}:</strong>{' '}
                            {project.employees.length === 0
                              ? d.projectNoEmployees
                              : project.employees.map((e) => e.fullName).join('، ')}
                          </span>
                        </div>
                      </div>

                      <div className="project-row-actions">
                        <button
                          type="button"
                          className="table-btn"
                          onClick={() => openProjectDetails(project)}
                        >
                          {d.openProject}
                        </button>
                        {isManagement && (
                          <button
                            type="button"
                            className="danger-solid-btn"
                            disabled={deletingProjectId === project.id}
                            onClick={() => void handleDeleteProject(project.id)}
                          >
                            {deletingProjectId === project.id
                              ? d.deletingProjectBtn
                              : `⚠ ${d.deleteProjectBtn}`}
                          </button>
                        )}
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>

      {/* Project Details & Tasks Modal */}
      {openProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card project-detail-modal">
            <div className="project-detail-head">
              <div className="project-detail-title-wrap">
                <h3>{openProject.name}</h3>
                <div className="project-detail-badges">
                  {openProject.isApproved === false ? (
                    <span className="report-approval-badge pending">
                      ⏳ {d.pendingApprovalBadge}
                    </span>
                  ) : (
                    <span className="report-approval-badge approved">
                      ✓ {d.approvedMainProjectBadge}
                    </span>
                  )}
                </div>
              </div>
              <div className="project-detail-head-actions">
                <button
                  type="button"
                  className="table-btn"
                  onClick={() => {
                    setShowAddEmployees((value) => !value)
                    setAddEmployeesError(null)
                    setAddEmployeesFeedback(null)
                  }}
                >
                  {d.addEmployeesBtn}
                </button>
                {isManagement && (
                  <button
                    type="button"
                    className="danger-solid-btn"
                    disabled={deletingProjectId === openProject.id}
                    onClick={() => void handleDeleteProject(openProject.id)}
                  >
                    {deletingProjectId === openProject.id
                      ? d.deletingProjectBtn
                      : `⚠ ${d.deleteProjectBtn}`}
                  </button>
                )}
              </div>
              <button
                type="button"
                className="ghost-btn project-detail-close-btn"
                onClick={closeProjectDetails}
              >
                ✕ {d.closeProject}
              </button>
            </div>

            {openProject.isApproved === false && (
              <div className="report-approval-box pending" style={{ marginBottom: '14px' }}>
                <p style={{ margin: '0 0 8px' }}>{d.pendingApprovalHint}</p>
                <button
                  type="button"
                  className="primary-btn"
                  disabled={approvingProjectId === openProject.id}
                  onClick={() => void handleApproveProject(openProject.id)}
                >
                  {approvingProjectId === openProject.id
                    ? d.approvingProjectBtn
                    : `✓ ${d.approveProjectBtn}`}
                </button>
              </div>
            )}

            {openProject.description && (
              <p className="project-detail-desc">{openProject.description}</p>
            )}

            <div className="project-detail-meta">
              <div className="project-meta-item">
                <span>{d.projectDept}</span>
                <strong>{openProject.department || 'â€”'}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectLocation}</span>
                <strong>{openProject.location || d.projectNoLocation}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectStart}</span>
                <strong>{formatProjectDate(openProject.startDate)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectDelivery}</span>
                <strong>{formatProjectDate(openProject.deliveryDate)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{d.projectCreatedByLabel}</span>
                <strong>{openProject.createdByName || '—'}</strong>
              </div>
            </div>

            {addEmployeesFeedback && <div className="alert-success">{addEmployeesFeedback}</div>}

            {showAddEmployees && (
              <form className="add-employees-panel" onSubmit={handleAddProjectEmployees}>
                <div className="add-employees-head">
                  <div>
                    <h4>{d.addEmployeesTitle}</h4>
                    <p>{d.addEmployeesHint}</p>
                  </div>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      setShowAddEmployees(false)
                      resetAddEmployeesForm()
                    }}
                  >
                    {d.modalCancel}
                  </button>
                </div>

                {addEmployeesError && <div className="alert-error">{addEmployeesError}</div>}

                {assignableEmployees.length === 0 ? (
                  <div className="employee-picker-empty">{d.allEmployeesAssigned}</div>
                ) : (
                  <div className="employee-picker">
                    {assignableEmployees.map((employee) => (
                      <label key={employee.id} className="employee-option">
                        <input
                          type="checkbox"
                          checked={newProjectEmployeeIds.includes(employee.id)}
                          onChange={() => toggleNewProjectEmployee(employee.id)}
                        />
                        <span className="employee-option-info">
                          <span>{employee.fullName}</span>
                          <small>
                            {employee.department} Â· {jobTitleLabel(employee.jobTitle)}
                          </small>
                        </span>
                      </label>
                    ))}
                  </div>
                )}

                <div className="add-employees-actions">
                  <span className="add-employees-count">
                    {newProjectEmployeeIds.length} {d.selectedCount}
                  </span>
                  <button
                    type="submit"
                    className="primary-btn"
                    disabled={addingEmployees || newProjectEmployeeIds.length === 0}
                  >
                    {addingEmployees ? d.addEmployeesSaving : d.addEmployeesSave}
                  </button>
                </div>
              </form>
            )}

            <div className="tasks-section-head">
              <div>
                <h4>{d.projectTasksTitle}</h4>
                <p>{d.projectTasksSubtitle}</p>
              </div>
              <div className="tasks-section-actions">
                <span className="task-total-badge">
                  {openProject.tasks.length} {d.taskCount}
                </span>
              </div>
            </div>

            {taskError && <div className="alert-error">{taskError}</div>}
            {taskFeedback && <div className="alert-success">{taskFeedback}</div>}

            <div className="employee-task-list">
              {(() => {
                const unassignedTasks = openProject.tasks.filter(
                  (task) =>
                    (!task.employeeId ||
                      task.employeeId === '00000000-0000-0000-0000-000000000000') &&
                    (task.assignees ?? []).length === 0,
                )
                if (unassignedTasks.length === 0) return null
                return (
                  <section className="employee-task-group">
                    <div className="employee-task-head">
                      <div className="employee-task-info">
                        <strong>{d.unassignedTasksSection}</strong>
                        <small>{unassignedTasks.length}</small>
                      </div>
                    </div>
                    <ul className="task-list">
                      {unassignedTasks.map((task) => (
                        <li key={task.id} className="task-item" style={{ flexWrap: 'wrap' }}>
                          <div className="task-item-main">
                            <strong>{task.title}</strong>
                            {task.description && <p>{task.description}</p>}
                            {(task.startDate || task.deliveryDate) && (
                              <span className="task-dates">
                                {formatTaskDate(task.startDate)} → {formatTaskDate(task.deliveryDate)}
                              </span>
                            )}
                          </div>
                          <div className="task-item-actions" style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
                            <span className={`task-status-badge ${task.status.toLowerCase()}`}>
                              {taskStatusLabel(task.status)}
                            </span>
                            <button
                              type="button"
                              className={`icon-edit-btn ${editingTaskId === task.id ? 'active' : ''}`}
                              title={d.editTaskBtn}
                              aria-label={d.editTaskBtn}
                              onClick={() =>
                                editingTaskId === task.id
                                  ? cancelEditTask()
                                  : openEditTask(task)
                              }
                            >
                              ✎
                            </button>
                            <select
                              value={assignDrafts[task.id] ?? ''}
                              onChange={(e) =>
                                setAssignDrafts((prev) => ({
                                  ...prev,
                                  [task.id]: e.target.value,
                                }))
                              }
                            >
                              <option value="">{d.assignTaskEmployee}</option>
                              {openProject.employees.map((emp) => (
                                <option key={emp.id} value={emp.id}>
                                  {emp.fullName}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              className="table-btn"
                              disabled={!assignDrafts[task.id] || assigningTaskId === task.id}
                              onClick={() => void handleAssignTask(openProject.id, task.id)}
                            >
                              {d.assignTaskBtn}
                            </button>
                          </div>
                          {editingTaskId === task.id && (
                            <form
                              className="task-form"
                              style={{ width: '100%', marginTop: '10px' }}
                              onSubmit={(e) => void handleUpdateTask(e, openProject.id, task)}
                            >
                              <div className="field-group">
                                <label>{d.taskTitle}</label>
                                <input
                                  type="text"
                                  value={editTaskTitle}
                                  onChange={(e) => setEditTaskTitle(e.target.value)}
                                  placeholder={d.taskTitlePh}
                                  required
                                  minLength={2}
                                  maxLength={200}
                                />
                              </div>
                              <div className="field-group">
                                <label>{d.taskDescription}</label>
                                <textarea
                                  rows={2}
                                  value={editTaskDescription}
                                  onChange={(e) => setEditTaskDescription(e.target.value)}
                                  placeholder={d.taskDescriptionPh}
                                  maxLength={1000}
                                />
                              </div>
                              <div className="task-form-footer">
                                <div className="field-group">
                                  <label>{d.taskStartDate}</label>
                                  <input
                                    type="datetime-local"
                                    value={editTaskStartDate}
                                    onChange={(e) => setEditTaskStartDate(e.target.value)}
                                  />
                                </div>
                                <div className="field-group">
                                  <label>{d.taskDeliveryDate}</label>
                                  <input
                                    type="datetime-local"
                                    value={editTaskDeliveryDate}
                                    onChange={(e) => setEditTaskDeliveryDate(e.target.value)}
                                  />
                                </div>
                                <div className="task-form-actions">
                                  <button
                                    type="button"
                                    className="ghost-btn"
                                    onClick={cancelEditTask}
                                    disabled={savingTask}
                                  >
                                    {d.modalCancel}
                                  </button>
                                  <button
                                    type="submit"
                                    className="primary-btn"
                                    disabled={savingTask}
                                  >
                                    {savingTask ? d.savingTaskBtn : d.saveTaskBtn}
                                  </button>
                                </div>
                              </div>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  </section>
                )
              })()}
              {openProject.employees.length === 0 ? (
                <div className="projects-empty">{d.projectNoEmployees}</div>
              ) : (
                openProject.employees.map((employee) => {
                  const employeeTasks = openProject.tasks.filter(
                    (task) =>
                      task.employeeId === employee.id ||
                      (task.assignees ?? []).some((a) => a.id === employee.id),
                  )
                  const isFormOpen = taskEmployeeId === employee.id

                  return (
                    <section key={employee.id} className="employee-task-group">
                      <div className="employee-task-head">
                        <div className="employee-task-info">
                          <strong>{employee.fullName}</strong>
                          <small>{employee.department}</small>
                          {employee.addedAtUtc && (
                            <small className="employee-added-date">
                              {d.addedToProject} {formatProjectDate(employee.addedAtUtc)}
                            </small>
                          )}
                        </div>
                        <button
                          type="button"
                          className="table-btn"
                          onClick={() => {
                            if (isFormOpen) {
                              setTaskEmployeeId(null)
                              resetTaskForm()
                            } else {
                              resetTaskForm()
                              setTaskEmployeeId(employee.id)
                              setNewTaskAssigneeIds([employee.id])
                            }
                            setTaskFeedback(null)
                          }}
                        >
                          {d.addTaskBtn}
                        </button>
                      </div>

                      {employeeTasks.length === 0 ? (
                        <p className="employee-task-empty">{d.taskNoTasks}</p>
                      ) : (
                        <ul className="task-list">
                          {employeeTasks.map((task) => {
                            const availableTargets = openProject.employees.filter(
                              (emp) =>
                                emp.id !== employee.id &&
                                !(task.assignees ?? []).some((a) => a.id === emp.id),
                            )

                            return (
                              <li key={task.id} className="task-item" style={{ flexWrap: 'wrap' }}>
                                <div className="task-item-main">
                                  <strong>{task.title}</strong>
                                  {task.description && <p>{task.description}</p>}
                                  {(task.startDate || task.deliveryDate) && (
                                    <span className="task-dates">
                                      {formatTaskDate(task.startDate)} → {formatTaskDate(task.deliveryDate)}
                                    </span>
                                  )}
                                  {task.assignees && task.assignees.length > 1 && (
                                    <div className="task-assignees">
                                      {task.assignees.map((a) => (
                                        <span key={a.id} className="task-assignee-chip">{a.fullName}</span>
                                      ))}
                                    </div>
                                  )}
                                </div>
                                <div
                                  className="task-item-actions"
                                  style={{
                                    display: 'flex',
                                    gap: '8px',
                                    alignItems: 'center',
                                  }}
                                >
                                  <select
                                    className={`task-status-select ${task.status.toLowerCase()}`}
                                    value={task.status}
                                    disabled={updatingTaskId === task.id}
                                    onChange={(e) =>
                                      handleTaskStatusChange(
                                        openProject.id,
                                        task,
                                        e.target.value as TaskStatus,
                                      )
                                    }
                                  >
                                    {TASK_STATUS_OPTIONS.map((status) => (
                                      <option key={status} value={status}>
                                        {taskStatusLabel(status)}
                                      </option>
                                    ))}
                                  </select>
                                  <button
                                    type="button"
                                    className={`icon-edit-btn ${editingTaskId === task.id ? 'active' : ''}`}
                                    title={d.editTaskBtn}
                                    aria-label={d.editTaskBtn}
                                    onClick={() =>
                                      editingTaskId === task.id
                                        ? cancelEditTask()
                                        : openEditTask(task)
                                    }
                                  >
                                    ✎
                                  </button>
                                </div>
                                {editingTaskId === task.id && (
                                  <form
                                    className="task-form"
                                    style={{ width: '100%', marginTop: '10px' }}
                                    onSubmit={(e) =>
                                      void handleUpdateTask(e, openProject.id, task, employee.id)
                                    }
                                  >
                                    <div className="field-group">
                                      <label>{d.taskTitle}</label>
                                      <input
                                        type="text"
                                        value={editTaskTitle}
                                        onChange={(e) => setEditTaskTitle(e.target.value)}
                                        placeholder={d.taskTitlePh}
                                        required
                                        minLength={2}
                                        maxLength={200}
                                      />
                                    </div>
                                    <div className="field-group">
                                      <label>{d.taskDescription}</label>
                                      <textarea
                                        rows={2}
                                        value={editTaskDescription}
                                        onChange={(e) => setEditTaskDescription(e.target.value)}
                                        placeholder={d.taskDescriptionPh}
                                        maxLength={1000}
                                      />
                                    </div>
                                    {availableTargets.length > 0 && (
                                      <div className="field-group">
                                        <label>{d.transferTaskEmployee}</label>
                                        <select
                                          value={editTaskTransferTo}
                                          onChange={(e) => setEditTaskTransferTo(e.target.value)}
                                        >
                                          <option value="">{employee.fullName}</option>
                                          {availableTargets.map((emp) => (
                                            <option key={emp.id} value={emp.id}>
                                              {emp.fullName}
                                            </option>
                                          ))}
                                        </select>
                                      </div>
                                    )}
                                    <div className="task-form-footer">
                                      <div className="field-group">
                                        <label>{d.taskStartDate}</label>
                                        <input
                                          type="datetime-local"
                                          value={editTaskStartDate}
                                          onChange={(e) => setEditTaskStartDate(e.target.value)}
                                        />
                                      </div>
                                      <div className="field-group">
                                        <label>{d.taskDeliveryDate}</label>
                                        <input
                                          type="datetime-local"
                                          value={editTaskDeliveryDate}
                                          onChange={(e) => setEditTaskDeliveryDate(e.target.value)}
                                        />
                                      </div>
                                      <div className="task-form-actions">
                                        <button
                                          type="button"
                                          className="ghost-btn"
                                          onClick={cancelEditTask}
                                          disabled={savingTask}
                                        >
                                          {d.modalCancel}
                                        </button>
                                        <button
                                          type="submit"
                                          className="primary-btn"
                                          disabled={savingTask}
                                        >
                                          {savingTask ? d.savingTaskBtn : d.saveTaskBtn}
                                        </button>
                                      </div>
                                    </div>
                                  </form>
                                )}
                              </li>
                            )
                          })}
                        </ul>
                      )}

                      {isFormOpen && (
                        <form
                          className="task-form"
                          onSubmit={(e) => handleCreateTask(e, openProject.id, employee.id)}
                        >
                          <div className="field-group">
                            <label htmlFor={`task-title-${employee.id}`}>{d.taskTitle}</label>
                            <input
                              id={`task-title-${employee.id}`}
                              type="text"
                              value={taskTitle}
                              onChange={(e) => setTaskTitle(e.target.value)}
                              placeholder={d.taskTitlePh}
                              required
                              minLength={2}
                              maxLength={200}
                            />
                          </div>

                          <div className="field-group">
                            <label htmlFor={`task-description-${employee.id}`}>
                              {d.taskDescription}
                            </label>
                            <textarea
                              id={`task-description-${employee.id}`}
                              rows={2}
                              value={taskDescription}
                              onChange={(e) => setTaskDescription(e.target.value)}
                              placeholder={d.taskDescriptionPh}
                              maxLength={1000}
                            />
                          </div>

                                                     <div className="field-group">
                            <label>{d.taskAssignees}</label>
                            <div className="employee-picker task-assignee-picker">
                              {openProject.employees.map((projectEmployee) => (
                                <label
                                  key={projectEmployee.id}
                                  className="employee-option"
                                >
                                  <input
                                    type="checkbox"
                                    checked={newTaskAssigneeIds.includes(projectEmployee.id)}
                                    disabled={creatingTask}
                                    onChange={() => toggleNewTaskAssignee(projectEmployee.id)}
                                  />
                                  <span className="employee-option-info">
                                    <span>{projectEmployee.fullName}</span>
                                    <small>{projectEmployee.department}</small>
                                  </span>
                                </label>
                              ))}
                            </div>
                            <small className="field-hint">{d.taskAssigneesHint}</small>
                          </div>

                          <div className="task-form-footer">
                            <div className="field-group">
                              <label htmlFor={`task-start-${employee.id}`}>{d.taskStartDate}</label>
                              <input
                                id={`task-start-${employee.id}`}
                                type="datetime-local"
                                value={newTaskStartDate}
                                onChange={(e) => setNewTaskStartDate(e.target.value)}
                              />
                            </div>
                            <div className="field-group">
                              <label htmlFor={`task-delivery-${employee.id}`}>{d.taskDeliveryDate}</label>
                              <input
                                id={`task-delivery-${employee.id}`}
                                type="datetime-local"
                                value={newTaskDeliveryDate}
                                onChange={(e) => setNewTaskDeliveryDate(e.target.value)}
                              />
                            </div>

                            <div className="task-form-actions">
                              <button
                                type="button"
                                className="ghost-btn"
                                onClick={() => {
                                  setTaskEmployeeId(null)
                                  resetTaskForm()
                                }}
                                disabled={creatingTask}
                              >
                                {d.modalCancel}
                              </button>
                              <button type="submit" className="primary-btn" disabled={creatingTask}>
                                {creatingTask ? d.taskSaving : d.taskSave}
                              </button>
                            </div>
                          </div>
                        </form>
                      )}
                    </section>
                  )
                })
              )}
            </div>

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
    </div>
  )
}
