import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { translations, translateError } from '../i18n/translations'
import {
  ApiError,
  addProjectEmployeesApi,
  createTaskApi,
  createUserApi,
  fetchProjectsApi,
  fetchUsersApi,
  resetUserPasswordApi,
  updateTaskStatusApi,
  updateUserStatusApi,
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
  UserRole,
} from '../types/auth'

const PROJECT_STATUS_OPTIONS: ProjectStatus[] = ['New', 'InProgress', 'Completed', 'OnHold']
const JOB_TITLE_OPTIONS: JobTitle[] = ['Engineer', 'Technician', 'Worker', 'Assistant']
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
  const [loadingUsers, setLoadingUsers] = useState(isManagement)
  const [usersError, setUsersError] = useState<string | null>(null)
  const [actionFeedback, setActionFeedback] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'All' | UserRole>('All')

  // Projects state
  const [projects, setProjects] = useState<Project[]>([])
  const [loadingProjects, setLoadingProjects] = useState(isManagement)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [projectFeedback] = useState<string | null>(null)
  const [projectSearch, setProjectSearch] = useState('')
  const [projectStatusFilter, setProjectStatusFilter] = useState<'All' | ProjectStatus>('All')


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

  // Add employees to an existing project
  const [showAddEmployees, setShowAddEmployees] = useState(false)
  const [newProjectEmployeeIds, setNewProjectEmployeeIds] = useState<string[]>([])
  const [addingEmployees, setAddingEmployees] = useState(false)
  const [addEmployeesError, setAddEmployeesError] = useState<string | null>(null)
  const [addEmployeesFeedback, setAddEmployeesFeedback] = useState<string | null>(null)

  // Create user modal state
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [newFullName, setNewFullName] = useState('')
  const [newUsername, setNewUsername] = useState('')
  const [newDepartment, setNewDepartment] = useState('')
  const [newRole, setNewRole] = useState<UserRole>('Employee')
  const [newJobTitle, setNewJobTitle] = useState<JobTitle>('Engineer')
  const [newPassword, setNewPassword] = useState('')
  const [creating, setCreating] = useState(false)
  const [createError, setCreateError] = useState<string | null>(null)

  // Reset password modal state
  const [resetTarget, setResetTarget] = useState<UserProfile | null>(null)
  const [resetPasswordVal, setResetPasswordVal] = useState('')
  const [resetting, setResetting] = useState(false)
  const [resetError, setResetError] = useState<string | null>(null)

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

  const resetAddEmployeesForm = () => {
    setNewProjectEmployeeIds([])
    setAddEmployeesError(null)
  }

  const toggleNewProjectEmployee = (employeeId: string) => {
    setNewProjectEmployeeIds((prev) =>
      prev.includes(employeeId) ? prev.filter((id) => id !== employeeId) : [...prev, employeeId],
    )
  }

  const handleToggleStatus = async (target: UserProfile) => {
    if (target.id === user.id) return
    setActionFeedback(null)
    setUsersError(null)
    try {
      const updated = await updateUserStatusApi(token, target.id, !target.isActive)
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)))
      setActionFeedback(d.createSuccess)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setUsersError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    }
  }

  const handleCreateUser = async (e: FormEvent) => {
    e.preventDefault()
    setCreateError(null)
    setActionFeedback(null)

    setCreating(true)
    try {
      const created = await createUserApi(token, {
        fullName: newFullName.trim(),
        username: newUsername.trim(),
        department: newDepartment.trim(),
        role: newRole,
        jobTitle: newJobTitle,
        password: newPassword,
      })
      setUsers((prev) => [created, ...prev])
      setShowCreateModal(false)
      setNewFullName('')
      setNewUsername('')
      setNewDepartment('')
      setNewRole('Employee')
      setNewJobTitle('Engineer')
      setNewPassword('')
      setActionFeedback(d.createSuccess)
    } catch (err) {
      setCreateError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setCreating(false)
    }
  }

  const loadUsers = useCallback(async () => {
    if (!isManagement) return
    setLoadingUsers(true)
    setUsersError(null)
    try {
      const list = await fetchUsersApi(token)
      setUsers(list)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setUsersError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setLoadingUsers(false)
    }
  }, [isManagement, lang, onSignOut, t.errors.UNKNOWN, token])

  useEffect(() => {
    if (!isManagement) return
    let active = true
    fetchUsersApi(token)
      .then((list) => {
        if (active) {
          setUsers(list)
          setUsersError(null)
        }
      })
      .catch((err) => {
        if (!active) return
        if (err instanceof ApiError && err.status === 401) {
          onSignOut()
          return
        }
        setUsersError(
          err instanceof ApiError
            ? translateError(lang, err.code, err.accountRole, err.message)
            : t.errors.UNKNOWN,
        )
      })
      .finally(() => {
        if (active) setLoadingUsers(false)
      })

    return () => {
      active = false
    }
  }, [isManagement, lang, onSignOut, t.errors.UNKNOWN, token])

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

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return users.filter((u) => {
      if (roleFilter !== 'All' && u.role !== roleFilter) return false
      if (!q) return true
      return (
        u.fullName.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.department.toLowerCase().includes(q)
      )
    })
  }, [roleFilter, searchQuery, users])

  const stats = useMemo(() => {
    const total = users.length
    const management = users.filter((u) => u.role === 'Management').length
    const employees = users.filter((u) => u.role === 'Employee').length
    const activeCount = users.filter((u) => u.isActive).length
    return { total, management, employees, activeCount }
  }, [users])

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
      if (projectStatusFilter !== 'All' && p.status !== projectStatusFilter) return false
      if (!q) return true
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.location.toLowerCase().includes(q) ||
        p.department.toLowerCase().includes(q) ||
        p.employees.some((e) => e.fullName.toLowerCase().includes(q))
      )
    })
  }, [projectSearch, projectStatusFilter, projects])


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

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault()
    if (!resetTarget) return
    setResetError(null)
    setActionFeedback(null)

    setResetting(true)
    try {
      await resetUserPasswordApi(token, resetTarget.id, resetPasswordVal)
      setResetTarget(null)
      setResetPasswordVal('')
      setActionFeedback(d.resetSuccess)
    } catch (err) {
      setResetError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setResetting(false)
    }
  }

  const formatDate = (iso: string | null) => {
    if (!iso) return d.firstLogin
    return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }

  const formatProjectDate = (iso: string | null) => {
    if (!iso) return d.projectNoDate
    return new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
    })
  }

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">{t.brandName}</span>
          <span className={`role-badge ${user.role.toLowerCase()}`}>{t.roles[user.role]}</span>
        </div>

        <div className="topbar-actions">
          <div className="user-chip">
            <span className="user-chip-name">{user.fullName}</span>
            <span className="user-chip-sub" dir="ltr">
              @{user.username}
            </span>
          </div>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('home')}>
            {t.navHome}
          </button>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('missions')}>
            {t.navMissions}
          </button>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('reports')}>
            {t.navReports}
          </button>
          <button type="button" className="ghost-btn" onClick={onToggleLang}>
            {t.switchLang}
          </button>
          <button type="button" className="logout-btn" onClick={onSignOut}>
            {d.signOut}
          </button>
        </div>
      </header>

      <main className="dash-main">
        {/* Profile Hero */}
        <section className="profile-banner">
          <div>
            <p className="welcome-eyebrow">{d.welcomeBack}</p>
            <h1>{user.fullName}</h1>
          </div>
          <div className="profile-meta-grid">
            <div className="meta-item">
              <span>{d.username}</span>
              <strong dir="ltr">@{user.username}</strong>
            </div>
            <div className="meta-item">
              <span>{d.role}</span>
              <strong>{t.roles[user.role]}</strong>
            </div>
            <div className="meta-item">
              <span>{d.jobTitle}</span>
              <strong>{jobTitleLabel(user.jobTitle)}</strong>
            </div>
            <div className="meta-item">
              <span>{d.department}</span>
              <strong>{user.department}</strong>
            </div>
            <div className="meta-item">
              <span>{d.lastLogin}</span>
              <strong>{formatDate(user.lastLoginAtUtc)}</strong>
            </div>
          </div>
        </section>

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
            {/* Management KPIs */}
            <section className="stats-grid">
              <article className="stat-card">
                <span>{d.statsTotal}</span>
                <strong>{stats.total}</strong>
              </article>
              <article className="stat-card">
                <span>{d.statsManagement}</span>
                <strong>{stats.management}</strong>
              </article>
              <article className="stat-card">
                <span>{d.statsEmployees}</span>
                <strong>{stats.employees}</strong>
              </article>
              <article className="stat-card">
                <span>{d.statsActive}</span>
                <strong>{stats.activeCount}</strong>
              </article>
            </section>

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
                    className={`filter-pill ${projectStatusFilter === 'All' ? 'active' : ''}`}
                    onClick={() => setProjectStatusFilter('All')}
                  >
                    {d.projectFilterAll}
                  </button>
                  {PROJECT_STATUS_OPTIONS.map((status) => (
                    <button
                      key={status}
                      type="button"
                      className={`filter-pill ${projectStatusFilter === status ? 'active' : ''}`}
                      onClick={() => setProjectStatusFilter(status)}
                    >
                      {projectStatusLabel(status)}
                    </button>
                  ))}
                </div>
              </div>

              {projectFeedback && <div className="alert-success">{projectFeedback}</div>}
              {projectsError && (
                <div className="alert-error">
                  <span>{projectsError}</span>
                  <button type="button" className="alert-action" onClick={loadProjects}>
                    ↻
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
                      <div className="project-card-head">
                        <h3>{project.name}</h3>
                        <span className={`project-status ${project.status.toLowerCase()}`}>
                          {projectStatusLabel(project.status)}
                        </span>
                      </div>
                      {project.description && (
                        <p className="project-desc">{project.description}</p>
                      )}
                      <div className="project-meta">
                        <div className="project-meta-item">
                          <span>{d.projectDept}</span>
                          <strong>{project.department || '—'}</strong>
                        </div>
                        <div className="project-meta-item">
                          <span>{d.projectLocation}</span>
                          <strong>{project.location || d.projectNoLocation}</strong>
                        </div>
                        <div className="project-meta-item">
                          <span>{d.projectStart}</span>
                          <strong>{formatProjectDate(project.startDate)}</strong>
                        </div>
                        <div className="project-meta-item">
                          <span>{d.projectDelivery}</span>
                          <strong>{formatProjectDate(project.deliveryDate)}</strong>
                        </div>
                      </div>
                      <div className="project-employees">
                        <span className="project-employees-label">{d.projectEmployees}</span>
                        {project.employees.length === 0 ? (
                          <span className="project-employees-empty">{d.projectNoEmployees}</span>
                        ) : (
                          <div className="project-employee-chips">
                            {project.employees.map((employee) => (
                              <span
                                key={employee.id}
                                className="project-employee-chip"
                                title={employee.department}
                              >
                                {employee.fullName}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      <footer className="project-footer">
                        <span>
                          {d.projectAddedBy} {project.createdByName || '—'}
                        </span>
                        <div className="project-footer-end">
                          <span>
                            {project.tasks.length} {d.taskCount}
                          </span>
                          <button
                            type="button"
                            className="table-btn"
                            onClick={() => openProjectDetails(project)}
                          >
                            {d.openProject}
                          </button>
                        </div>
                      </footer>
                    </article>
                  ))}
                </div>
              )}
            </section>

            {/* User Management Panel */}
            <section className="users-panel">
              <div className="panel-header">
                <div>
                  <h2>{d.usersTitle}</h2>
                  <p>{d.usersSubtitle}</p>
                </div>
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => {
                    setCreateError(null)
                    setShowCreateModal(true)
                  }}
                >
                  {d.addUserBtn}
                </button>
              </div>

              <div className="panel-toolbar">
                <input
                  type="search"
                  className="search-input"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={d.searchPlaceholder}
                />
                <div className="filter-pills">
                  {(['All', 'Management', 'Employee'] as const).map((filterKey) => (
                    <button
                      key={filterKey}
                      type="button"
                      className={`filter-pill ${roleFilter === filterKey ? 'active' : ''}`}
                      onClick={() => setRoleFilter(filterKey)}
                    >
                      {filterKey === 'All'
                        ? d.filterAll
                        : filterKey === 'Management'
                          ? d.filterManagement
                          : d.filterEmployee}
                    </button>
                  ))}
                </div>
              </div>

              {actionFeedback && <div className="alert-success">{actionFeedback}</div>}
              {usersError && (
                <div className="alert-error">
                  <span>{usersError}</span>
                  <button type="button" className="alert-action" onClick={loadUsers}>
                    ↻
                  </button>
                </div>
              )}

              <div className="table-wrap">
                <table className="users-table">
                  <thead>
                    <tr>
                      <th>{d.colName}</th>
                      <th>{d.colUsername}</th>
                      <th>{d.colRole}</th>
                      <th>{d.colJobTitle}</th>
                      <th>{d.colDepartment}</th>
                      <th>{d.colStatus}</th>
                      <th>{d.colLastLogin}</th>
                      <th>{d.colActions}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loadingUsers ? (
                      <tr>
                        <td colSpan={8} className="table-empty">
                          ...
                        </td>
                      </tr>
                    ) : filteredUsers.length === 0 ? (
                      <tr>
                        <td colSpan={8} className="table-empty">
                          —
                        </td>
                      </tr>
                    ) : (
                      filteredUsers.map((item) => {
                        const isSelf = item.id === user.id
                        return (
                          <tr key={item.id}>
                            <td>
                              <div className="cell-name">
                                <span>{item.fullName}</span>
                                {isSelf && <span className="you-tag">{d.youBadge}</span>}
                              </div>
                            </td>
                            <td dir="ltr">
                              <code className="username-code">{item.username}</code>
                            </td>
                            <td>
                              <span className={`role-badge ${item.role.toLowerCase()}`}>
                                {t.roles[item.role]}
                              </span>
                            </td>
                            <td>{jobTitleLabel(item.jobTitle)}</td>
                            <td>{item.department}</td>
                            <td>
                              <span
                                className={`status-pill ${item.isActive ? 'status-ok' : 'status-err'}`}
                              >
                                <span className="status-indicator" />
                                {item.isActive ? d.active : d.inactive}
                              </span>
                            </td>
                            <td className="date-cell">{formatDate(item.lastLoginAtUtc)}</td>
                            <td>
                              <div className="row-actions">
                                <button
                                  type="button"
                                  className="table-btn"
                                  disabled={isSelf}
                                  onClick={() => handleToggleStatus(item)}
                                >
                                  {item.isActive ? d.disableBtn : d.enableBtn}
                                </button>
                                <button
                                  type="button"
                                  className="table-btn"
                                  onClick={() => {
                                    setResetTarget(item)
                                    setResetPasswordVal('')
                                    setResetError(null)
                                  }}
                                >
                                  {d.resetPassBtn}
                                </button>
                              </div>
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </section>
          </>
        )}
      </main>

      {/* Project Details & Tasks Modal */}
      {openProject && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card project-detail-modal">
            <div className="project-detail-head">
              <div>
                <p className="welcome-eyebrow">{d.projectsTitle}</p>
                <h3>{openProject.name}</h3>
              </div>
              <div className="project-detail-head-actions">
                <span className={`project-status ${openProject.status.toLowerCase()}`}>
                  {projectStatusLabel(openProject.status)}
                </span>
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
                <button type="button" className="ghost-btn" onClick={closeProjectDetails}>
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
                <strong>{openProject.department || '—'}</strong>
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
                            {employee.department} · {jobTitleLabel(employee.jobTitle)}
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
              <span className="task-total-badge">
                {openProject.tasks.length} {d.taskCount}
              </span>
            </div>

            {taskError && <div className="alert-error">{taskError}</div>}
            {taskFeedback && <div className="alert-success">{taskFeedback}</div>}

            <div className="employee-task-list">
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
                          {employeeTasks.map((task) => (
                            <li key={task.id} className="task-item">
                              <div className="task-item-main">
                                <strong>{task.title}</strong>
                                {task.description && <p>{task.description}</p>}
                                {(task.startDate || task.deliveryDate) && (
                                  <span className="task-dates">
                                    {formatDate(task.startDate)} → {formatDate(task.deliveryDate)}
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
                            </li>
                          ))}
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
                                type="date"
                                value={newTaskStartDate}
                                onChange={(e) => setNewTaskStartDate(e.target.value)}
                              />
                            </div>
                            <div className="field-group">
                              <label htmlFor={`task-delivery-${employee.id}`}>{d.taskDeliveryDate}</label>
                              <input
                                id={`task-delivery-${employee.id}`}
                                type="date"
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
          </div>
        </div>
      )}

      {/* Create User Modal */}
      {showCreateModal && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3>{d.modalTitle}</h3>
            {createError && <div className="alert-error">{createError}</div>}
            <form className="modal-form" onSubmit={handleCreateUser}>
              <div className="field-group">
                <label htmlFor="new-fullname">{d.modalFullName}</label>
                <input
                  id="new-fullname"
                  type="text"
                  value={newFullName}
                  onChange={(e) => setNewFullName(e.target.value)}
                  placeholder={d.modalFullNamePh}
                  required
                  minLength={2}
                />
              </div>

              <div className="field-group">
                <label htmlFor="new-username">{d.modalUsername}</label>
                <input
                  id="new-username"
                  type="text"
                  dir="ltr"
                  value={newUsername}
                  onChange={(e) => setNewUsername(e.target.value)}
                  placeholder={d.modalUsernamePh}
                  required
                  minLength={3}
                  pattern="[a-zA-Z0-9._-]+"
                />
              </div>

              <div className="modal-row-2">
                <div className="field-group">
                  <label htmlFor="new-role">{d.modalRole}</label>
                  <select
                    id="new-role"
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as UserRole)}
                  >
                    <option value="Employee">{t.roles.Employee}</option>
                    <option value="Management">{t.roles.Management}</option>
                  </select>
                </div>

                <div className="field-group">
                  <label htmlFor="new-job-title">{d.modalJobTitle}</label>
                  <select
                    id="new-job-title"
                    value={newJobTitle}
                    onChange={(e) => setNewJobTitle(e.target.value as JobTitle)}
                  >
                    {JOB_TITLE_OPTIONS.map((jobTitle) => (
                      <option key={jobTitle} value={jobTitle}>
                        {t.jobTitles[jobTitle]}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="field-group">
                <label htmlFor="new-dept">{d.modalDepartment}</label>
                <input
                  id="new-dept"
                  type="text"
                  value={newDepartment}
                  onChange={(e) => setNewDepartment(e.target.value)}
                  placeholder={d.modalDepartmentPh}
                  required
                  minLength={2}
                />
              </div>

              <div className="field-group">
                <label htmlFor="new-password">{d.modalPassword}</label>
                <input
                  id="new-password"
                  type="text"
                  dir="ltr"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder={d.modalPasswordPh}
                  required
                  minLength={6}
                />
              </div>

              <div className="modal-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setShowCreateModal(false)}
                  disabled={creating}
                >
                  {d.modalCancel}
                </button>
                <button type="submit" className="primary-btn" disabled={creating}>
                  {creating ? d.modalCreating : d.modalCreate}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3>
              {d.resetModalTitle} {resetTarget.fullName} (
              <code dir="ltr">{resetTarget.username}</code>)
            </h3>
            {resetError && <div className="alert-error">{resetError}</div>}
            <form className="modal-form" onSubmit={handleResetPassword}>
              <div className="field-group">
                <label htmlFor="reset-pass">{d.resetNewPass}</label>
                <input
                  id="reset-pass"
                  type="text"
                  dir="ltr"
                  value={resetPasswordVal}
                  onChange={(e) => setResetPasswordVal(e.target.value)}
                  placeholder={d.modalPasswordPh}
                  required
                  minLength={6}
                />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => setResetTarget(null)}
                  disabled={resetting}
                >
                  {d.modalCancel}
                </button>
                <button type="submit" className="primary-btn" disabled={resetting}>
                  {d.resetSave}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
