import { AppTopbar } from './AppTopbar'
import { UserAccountsPanel } from './UserAccountsPanel'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { translateError, translations } from '../i18n/translations'
import { ApiError, fetchProjectsApi, fetchUsersApi } from '../services/api'
import type {
  AppRoute,
  Language,
  Project,
  ProjectTask,
  TaskDailyReport,
  UserProfile,
} from '../types/auth'

interface EmployeesPageProps {
  lang: Language
  token: string
  user: UserProfile
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

type RatingLevel = 'excellent' | 'good' | 'fair' | 'low' | 'none'
type StatusFilter = 'All' | 'Active' | 'Inactive'

interface EmployeeTaskRow {
  task: ProjectTask
  project: Project
  latestReport: TaskDailyReport | null
}

interface EmployeeRow {
  user: UserProfile
  projects: Project[]
  tasks: ProjectTask[]
  taskRows: EmployeeTaskRow[]
  doneTasks: number
  completionPct: number
  rating: RatingLevel
}

function ratingFor(completionPct: number, hasTasks: boolean): RatingLevel {
  if (!hasTasks) return 'none'
  if (completionPct >= 80) return 'excellent'
  if (completionPct >= 60) return 'good'
  if (completionPct >= 40) return 'fair'
  return 'low'
}

export function EmployeesPage({
  lang,
  token,
  user,
  onToggleLang,
  onNavigate,
  onSignOut,
}: EmployeesPageProps) {
  const t = translations[lang]
  const e = t.employees

  const [employees, setEmployees] = useState<UserProfile[]>([])
  const [projects, setProjects] = useState<Project[]>([])
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [users, projectList] = await Promise.all([
        fetchUsersApi(token),
        fetchProjectsApi(token),
      ])
      setEmployees(users.filter((item) => item.role === 'Employee'))
      setProjects(projectList)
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
    void load()
  }, [load])

  const jobTitleLabel = (jobTitle: UserProfile['jobTitle']) =>
    jobTitle ? t.jobTitles[jobTitle] : '-'

  const ratingLabel = (level: RatingLevel) => {
    switch (level) {
      case 'excellent':
        return e.ratingExcellent
      case 'good':
        return e.ratingGood
      case 'fair':
        return e.ratingFair
      case 'low':
        return e.ratingLow
      default:
        return e.ratingNone
    }
  }

  const formatDate = (iso: string | null) => {
    if (!iso) return '-'
    return new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
    })
  }

  const rows = useMemo<EmployeeRow[]>(() => {
    return employees
      .map((employee) => {
        const memberProjects = projects.filter((project) =>
          project.employees.some((member) => member.id === employee.id),
        )
        const taskRows = projects.flatMap((project) =>
          project.tasks
            .filter(
              (task) =>
                task.employeeId === employee.id ||
                (task.assignees ?? []).some((assignee) => assignee.id === employee.id),
            )
            .map((task) => {
              const ownReports = (task.dailyReports ?? [])
                .filter((report) => report.userId === employee.id)
                .sort(
                  (a, b) =>
                    b.reportDate.localeCompare(a.reportDate) ||
                    b.createdAtUtc.localeCompare(a.createdAtUtc),
                )
              return { task, project, latestReport: ownReports[0] ?? null }
            }),
        )
        const tasks = taskRows.map((row) => row.task)
        const doneTasks = tasks.filter((task) => task.status === 'Done').length
        const completionPct =
          tasks.length === 0
            ? 0
            : tasks.reduce(
                (sum, task) => sum + Math.min(100, Math.max(0, task.completionPercent ?? 0)),
                0,
              ) / tasks.length
        return {
          user: employee,
          projects: memberProjects,
          tasks,
          taskRows,
          doneTasks,
          completionPct,
          rating: ratingFor(completionPct, tasks.length > 0),
        }
      })
      .sort(
        (a, b) =>
          Number(b.user.isActive) - Number(a.user.isActive) ||
          b.completionPct - a.completionPct ||
          a.user.fullName.localeCompare(b.user.fullName, lang === 'ar' ? 'ar' : 'en'),
      )
  }, [employees, lang, projects])

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase()
    return rows.filter((row) => {
      const matchesSearch =
        !q ||
        row.user.fullName.toLowerCase().includes(q) ||
        row.user.username.toLowerCase().includes(q) ||
        row.user.department.toLowerCase().includes(q)
      const matchesStatus =
        statusFilter === 'All' ||
        (statusFilter === 'Active' ? row.user.isActive : !row.user.isActive)
      return matchesSearch && matchesStatus
    })
  }, [rows, search, statusFilter])

  const selectedRow = rows.find((row) => row.user.id === selectedEmployeeId) ?? null

  return (
    <div className="dash-shell home-shell employees-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        activeRoute="employees"
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main home-main">
        <section className="home-hero reports-hero">
          <div className="reports-heading">
            <p className="welcome-eyebrow">{e.badge}</p>
            <h1>{e.title}</h1>
            <p className="home-hero-subtitle">{e.subtitle}</p>
          </div>
          <button type="button" className="ghost-btn" onClick={() => void load()}>
            {t.missions.refreshBtn}
          </button>
        </section>

        {error && <div className="missions-alert error">{error}</div>}

        {loading ? (
          <section className="users-panel reports-panel">
            <div className="reports-empty">
              <p>{e.loading}</p>
            </div>
          </section>
        ) : (
          <section className="users-panel employees-panel">
            <div className="panel-header">
              <div>
                <h2>{e.listTitle}</h2>
                <p>{e.listSubtitle}</p>
              </div>
              <span className="missions-count-pill">{rows.length}</span>
            </div>

            <div className="employees-rating-legend">
              {(['excellent', 'good', 'fair', 'low', 'none'] as const).map((level) => (
                <span className="employees-legend-item" key={level}>
                  <i className={`rating-dot ${level}`} aria-hidden="true" />
                  {ratingLabel(level)}
                </span>
              ))}
            </div>

            <div className="panel-toolbar">
              <input
                type="search"
                className="search-input"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder={e.searchPlaceholder}
              />
              <div className="filter-pills">
                {(['All', 'Active', 'Inactive'] as const).map((value) => (
                  <button
                    type="button"
                    key={value}
                    className={`filter-pill ${statusFilter === value ? 'active' : ''}`}
                    onClick={() => setStatusFilter(value)}
                  >
                    {value === 'All'
                      ? e.filterAll
                      : value === 'Active'
                        ? e.filterActive
                        : e.filterInactive}
                  </button>
                ))}
              </div>
            </div>

            {filteredRows.length === 0 ? (
              <div className="reports-empty reports-empty-compact">
                <p>{e.empty}</p>
              </div>
            ) : (
              <div className="employees-list">
                {filteredRows.map((row) => {
                  const rating = row.rating
                  return (
                    <button
                      type="button"
                      className="employee-rating-card"
                      key={row.user.id}
                      onClick={() => setSelectedEmployeeId(row.user.id)}
                    >
                      <span
                        className={`emp-rating-bar ${rating}`}
                        title={ratingLabel(rating)}
                        aria-label={ratingLabel(rating)}
                      />

                      <div className="employee-rating-main">
                        <div className="employee-rating-head">
                          <div>
                            <strong>{row.user.fullName}</strong>
                            <span className="employee-username" dir="ltr">
                              @{row.user.username}
                            </span>
                          </div>
                          <span className={`employee-status ${row.user.isActive ? 'active' : 'inactive'}`}>
                            {row.user.isActive ? e.statusActive : e.statusInactive}
                          </span>
                        </div>

                        <div className="employee-rating-meta">
                          <span>{jobTitleLabel(row.user.jobTitle)}</span>
                          <span>{row.user.department || '-'}</span>
                        </div>
                      </div>

                      <div className="employee-rating-stats">
                        <span>
                          {e.projectsCount}: {row.projects.length}
                        </span>
                        <span>
                          {e.tasksCount}: {row.tasks.length}
                        </span>
                        <span>
                          {e.doneCount}: {row.doneTasks}
                        </span>
                      </div>

                      <div className="employee-rating-score">
                        <span className={`rating-label ${rating}`}>{ratingLabel(rating)}</span>
                        <strong>{Math.round(row.completionPct)}%</strong>
                        <small>{e.completion}</small>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          </section>
        )}

        <UserAccountsPanel
          lang={lang}
          token={token}
          currentUserId={user.id}
          onSignOut={onSignOut}
        />
      </main>

      {selectedRow && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card employee-detail-modal">
            <div className="employee-detail-head">
              <div>
                <p className="welcome-eyebrow">{e.listTitle}</p>
                <h3>{selectedRow.user.fullName}</h3>
                <span className="employee-username" dir="ltr">
                  @{selectedRow.user.username}
                </span>
              </div>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => setSelectedEmployeeId(null)}
              >
                {t.dashboard.closeProject}
              </button>
            </div>

            <div className="employee-detail-meta">
              <div className="project-meta-item">
                <span>{t.dashboard.modalJobTitle}</span>
                <strong>{jobTitleLabel(selectedRow.user.jobTitle)}</strong>
              </div>
              <div className="project-meta-item">
                <span>{t.dashboard.modalDepartment}</span>
                <strong>{selectedRow.user.department || '-'}</strong>
              </div>
              <div className="project-meta-item">
                <span>{t.dashboard.colStatus}</span>
                <strong>
                  {selectedRow.user.isActive ? e.statusActive : e.statusInactive}
                </strong>
              </div>
              <div className="project-meta-item">
                <span>{e.completion}</span>
                <strong>
                  {Math.round(selectedRow.completionPct)}% · {ratingLabel(selectedRow.rating)}
                </strong>
              </div>
            </div>

            <div className="employee-rating-stats">
              <span>
                {e.projectsCount}: {selectedRow.projects.length}
              </span>
              <span>
                {e.tasksCount}: {selectedRow.tasks.length}
              </span>
              <span>
                {e.doneCount}: {selectedRow.doneTasks}
              </span>
            </div>

            <div className="employee-task-reports">
              <h4>{e.dailyReportsTitle}</h4>
              {selectedRow.taskRows.length === 0 ? (
                <p className="employee-task-empty">{e.noTasks}</p>
              ) : (
                <ul>
                  {selectedRow.taskRows.map(({ task, project, latestReport }) => (
                    <li key={task.id}>
                      <div className="employee-task-report-head">
                        <strong>{task.title}</strong>
                        <span className="employee-task-progress">
                          {Math.min(100, Math.max(0, task.completionPercent ?? 0))}%
                        </span>
                      </div>
                      <span className="employee-task-project">{project.name}</span>
                      <div className="employee-report-track">
                        <i
                          style={{
                            width: `${Math.min(100, Math.max(0, task.completionPercent ?? 0))}%`,
                          }}
                        />
                      </div>
                      {latestReport ? (
                        <div className="employee-latest-report">
                          <span>
                            {e.latestReport}: {formatDate(latestReport.reportDate)} ·{' '}
                            {latestReport.completionPercent}%
                          </span>
                          <p>{latestReport.summary}</p>
                        </div>
                      ) : (
                        <span className="employee-no-report">{e.noDailyReport}</span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
