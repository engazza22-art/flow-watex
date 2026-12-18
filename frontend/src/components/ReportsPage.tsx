import { AppTopbar } from './AppTopbar'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { translateError, translations } from '../i18n/translations'
import { ApiError, fetchProjectsApi } from '../services/api'
import type {
  AppRoute,
  Language,
  Project,
  ProjectMember,
  ProjectTask,
  TaskDailyReport,
  UserProfile,
} from '../types/auth'

interface ReportsPageProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

interface TaskStats {
  total: number
  done: number
  current: number
  pending: number
  completionPct: number
}

interface EmployeeProjectRow {
  member: ProjectMember
  project: Project
  tasks: ProjectTask[]
  stats: TaskStats
}

interface EmployeeReportRow {
  member: ProjectMember
  projects: EmployeeProjectRow[]
  stats: TaskStats
}

interface ProjectReportRow {
  project: Project
  tasks: ProjectTask[]
  stats: TaskStats
  employees: EmployeeProjectRow[]
}

interface DailyReportEntry {
  report: TaskDailyReport
  task: ProjectTask
  project: Project
  employeeName: string
  department: string
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
}

function calculateTaskStats(tasks: ProjectTask[]): TaskStats {
  const done = tasks.filter((task) => task.status === 'Done').length
  const current = tasks.filter((task) => task.status === 'InProgress').length
  const pending = tasks.filter((task) => task.status === 'Todo').length
  const total = tasks.length
  const completionPct =
    total === 0
      ? 0
      : tasks.reduce((sum, task) => sum + clampPercent(task.completionPercent), 0) / total
  return {
    total,
    done,
    current,
    pending,
    completionPct,
  }
}

export function ReportsPage({
  lang,
  token,
  user,
  onToggleLang,
  onNavigate,
  onSignOut,
}: ReportsPageProps) {
  const t = translations[lang]
  const r = t.reports
  const d = t.dashboard
  const isEmployee = user?.role === 'Employee'
  const isManagement = user?.role === 'Management'
  const signedIn = Boolean(token && user)

  const [projects, setProjects] = useState<Project[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  type ReportTab = 'overview' | 'projects' | 'employees' | 'daily'
  type ReportDetail =
    | { kind: 'project'; id: string }
    | { kind: 'employee'; id: string }
    | { kind: 'myProject'; id: string }
    | null

  const [managementTab, setManagementTab] = useState<ReportTab>('overview')
  const [employeeTab, setEmployeeTab] = useState<'overview' | 'projects'>('overview')
  const [detail, setDetail] = useState<ReportDetail>(null)

  const load = useCallback(async () => {
    if (!token) return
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
    void load()
  }, [load])

  const projectStatusLabel = (status: Project['status']) => {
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

  const taskStatusLabel = (status: ProjectTask['status']) => {
    switch (status) {
      case 'InProgress':
        return r.statusCurrent
      case 'Done':
        return r.statusCompleted
      default:
        return r.statusPending
    }
  }

  const formatDate = (iso: string | null) => {
    if (!iso) return '—'
    const date = new Date(iso.includes('T') ? iso : `${iso}T00:00:00`)
    if (Number.isNaN(date.getTime())) return '—'
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(date)
  }

  const renderProgress = (pct: number, modifier = '') => (
    <div className={`reports-progress ${modifier}`}>
      <div
        className="reports-progress-fill"
        style={{ width: `${Math.max(0, Math.min(100, pct))}%` } as CSSProperties}
      />
    </div>
  )

  const renderStatsPills = (stats: TaskStats) => (
    <div className="reports-task-summary">
      <span className="reports-task-pill current">
        {r.currentTasks}: {stats.current}
      </span>
      <span className="reports-task-pill pending">
        {r.pendingTasks}: {stats.pending}
      </span>
      <span className="reports-task-pill completed">
        {r.completedTasks}: {stats.done}
      </span>
    </div>
  )

  const renderTaskList = (tasks: ProjectTask[], compact = false) => (
    <ul className={`reports-task-list ${compact ? 'reports-task-list-compact' : ''}`}>
      {tasks.map((task) => (
        <li className="reports-task-item" key={task.id}>
          <div className="reports-task-main">
            <strong>{task.title}</strong>
            {task.description && <p>{task.description}</p>}
          </div>
          <div className="reports-task-side">
            <span className={`reports-status-chip ${task.status.toLowerCase()}`}>
              {taskStatusLabel(task.status)}
            </span>
            <span className="reports-task-dates">
              {formatDate(task.startDate)} → {formatDate(task.deliveryDate)}
            </span>
            <div className="reports-task-progress">
              <span>{Math.round(clampPercent(task.completionPercent))}%</span>
              {renderProgress(task.completionPercent, 'compact task-progress')}
              {(task.dailyReports?.length ?? 0) > 0 && <small>{r.dailyReportBasis}</small>}
            </div>
          </div>
        </li>
      ))}
    </ul>
  )

  // Employee report data
  interface EmployeeProjectView {
    project: Project
    tasks: ProjectTask[]
    currentCount: number
  }

  const myTasksByProject = useMemo<EmployeeProjectView[]>(() => {
    if (!user) return []
    return projects
      .map((project) => {
        const tasks = project.tasks.filter(
          (task) =>
            task.employeeId === user.id ||
            (task.assignees ?? []).some((assignee) => assignee.id === user.id),
        )
        return {
          project,
          tasks,
          currentCount: tasks.filter((task) => task.status === 'InProgress').length,
        }
      })
      .sort((a, b) => {
        const aHasTasks = a.tasks.length > 0
        const bHasTasks = b.tasks.length > 0
        if (aHasTasks !== bHasTasks) return aHasTasks ? -1 : 1

        const aHasCurrent = a.currentCount > 0
        const bHasCurrent = b.currentCount > 0
        if (aHasCurrent !== bHasCurrent) return aHasCurrent ? -1 : 1
        if (a.currentCount !== b.currentCount) return b.currentCount - a.currentCount
        if (a.tasks.length !== b.tasks.length) return b.tasks.length - a.tasks.length

        return a.project.name.localeCompare(b.project.name, lang === 'ar' ? 'ar' : 'en')
      })
  }, [lang, projects, user])

  const allMyTasks = useMemo(
    () => myTasksByProject.flatMap((row) => row.tasks),
    [myTasksByProject],
  )

  const employeeKpis = useMemo(() => {
    const stats = calculateTaskStats(allMyTasks)
    return { projects: myTasksByProject.length, ...stats }
  }, [allMyTasks, myTasksByProject])

  const groupedTasks = (tasks: ProjectTask[]) => ({
    current: tasks.filter((task) => task.status === 'InProgress'),
    completed: tasks.filter((task) => task.status === 'Done'),
    pending: tasks.filter((task) => task.status === 'Todo'),
  })

  // Management report data
  const managementRows = useMemo<ProjectReportRow[]>(() => {
    const rows = projects.map((project) => {
      const employees: EmployeeProjectRow[] = project.employees.map((member) => {
        const tasks = project.tasks.filter(
          (task) =>
            task.employeeId === member.id ||
            (task.assignees ?? []).some((assignee) => assignee.id === member.id),
        )
        return { member, project, tasks, stats: calculateTaskStats(tasks) }
      })
      return {
        project,
        tasks: project.tasks,
        stats: calculateTaskStats(project.tasks),
        employees,
      }
    })

    const priority: Record<Project['status'], number> = {
      InProgress: 0,
      New: 1,
      OnHold: 2,
      Completed: 3,
    }

    return rows.sort(
      (a, b) =>
        priority[a.project.status] - priority[b.project.status] ||
        b.stats.completionPct - a.stats.completionPct ||
        a.project.name.localeCompare(b.project.name, lang === 'ar' ? 'ar' : 'en'),
    )
  }, [lang, projects])

  const employeeRows = useMemo<EmployeeReportRow[]>(() => {
    const map = new Map<string, EmployeeReportRow>()
    managementRows.forEach((row) => {
      row.employees.forEach((employeeRow) => {
        const existing = map.get(employeeRow.member.id)
        if (existing) {
          existing.projects.push(employeeRow)
        } else {
          map.set(employeeRow.member.id, {
            member: employeeRow.member,
            projects: [employeeRow],
            stats: calculateTaskStats([]),
          })
        }
      })
    })

    return Array.from(map.values())
      .map((row) => ({
        ...row,
        stats: calculateTaskStats(row.projects.flatMap((projectRow) => projectRow.tasks)),
      }))
      .sort((a, b) =>
        a.member.fullName.localeCompare(b.member.fullName, lang === 'ar' ? 'ar' : 'en'),
      )
  }, [lang, managementRows])

  const dailyReportGroups = useMemo(() => {
    const rows: DailyReportEntry[] = projects.flatMap((project) =>
      project.tasks.flatMap((task) =>
        (task.dailyReports ?? []).map((report) => {
          const member = project.employees.find((employee) => employee.id === report.userId)
          const assignee = (task.assignees ?? []).find((item) => item.id === report.userId)
          return {
            report,
            task,
            project,
            employeeName: member?.fullName || assignee?.fullName || report.userName,
            department: member?.department || assignee?.department || '',
          }
        }),
      ),
    )

    rows.sort((a, b) => {
      const byDate = b.report.reportDate.localeCompare(a.report.reportDate)
      if (byDate !== 0) return byDate
      const byCreated = b.report.createdAtUtc.localeCompare(a.report.createdAtUtc)
      if (byCreated !== 0) return byCreated
      return a.employeeName.localeCompare(b.employeeName, lang === 'ar' ? 'ar' : 'en')
    })

    const grouped = new Map<string, DailyReportEntry[]>()
    rows.forEach((entry) => {
      const dateKey = entry.report.reportDate.slice(0, 10)
      const existing = grouped.get(dateKey)
      if (existing) existing.push(entry)
      else grouped.set(dateKey, [entry])
    })
    return Array.from(grouped, ([date, entries]) => ({ date, entries }))
  }, [lang, projects])

  const selectedProjectRow =
    detail?.kind === 'project'
      ? managementRows.find((row) => row.project.id === detail.id) ?? null
      : null
  const selectedEmployeeRow =
    detail?.kind === 'employee'
      ? employeeRows.find((row) => row.member.id === detail.id) ?? null
      : null
  const selectedMyProjectRow =
    detail?.kind === 'myProject'
      ? myTasksByProject.find((row) => row.project.id === detail.id) ?? null
      : null

  const leaderboardRows = useMemo(
    () =>
      [...employeeRows].sort(
        (a, b) =>
          b.stats.completionPct - a.stats.completionPct ||
          b.stats.done - a.stats.done ||
          a.member.fullName.localeCompare(b.member.fullName, lang === 'ar' ? 'ar' : 'en'),
      ),
    [employeeRows, lang],
  )

  const managementKpis = useMemo(() => {
    const stats = calculateTaskStats(projects.flatMap((project) => project.tasks))
    return {
      projects: projects.length,
      inProgressProjects: projects.filter((project) => project.status === 'InProgress').length,
      completedProjects: projects.filter((project) => project.status === 'Completed').length,
      employees: employeeRows.length,
      ...stats,
    }
  }, [employeeRows.length, projects])

  const renderTabs = (
    tabs: { key: string; label: string }[],
    active: string,
    onChange: (key: string) => void,
  ) => (
    <div className="reports-tabs" role="tablist">
      {tabs.map((tab) => (
        <button
          key={tab.key}
          type="button"
          role="tab"
          aria-selected={active === tab.key}
          className={`reports-tab ${active === tab.key ? 'active' : ''}`}
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )

  const renderKpiGrid = (
    items: { label: string; value: string | number; modifier?: string }[],
  ) => (
    <section className="reports-kpi-grid">
      {items.map((item, index) => (
        <div className={`reports-kpi-card ${item.modifier ?? ''}`} key={index}>
          <span className="reports-kpi-label">{item.label}</span>
          <strong className="reports-kpi-value">{item.value}</strong>
        </div>
      ))}
    </section>
  )

  const renderPerformance = (stats: TaskStats, title: string, subtitle: string) => (
    <section className="users-panel reports-performance-panel">
      <div className="panel-header">
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
        <span className="reports-count-badge">{r.chartBreakdown}</span>
      </div>
      {stats.total === 0 ? (
        <div className="reports-empty reports-empty-compact">
          <p>{r.noTasksForChart}</p>
        </div>
      ) : (
        <div className="reports-performance-body">
          <div
            className="reports-donut completion-only"
            style={{ '--done-pct': `${stats.completionPct}%` } as CSSProperties}
          >
            <div className="reports-donut-inner">
              <strong>{Math.round(stats.completionPct)}%</strong>
              <span>{r.completionRate}</span>
            </div>
          </div>
          <div className="reports-performance-legend">
            <div className="reports-legend-row completed">
              <span className="reports-legend-dot" />
              <span className="reports-legend-label">{r.reportedCompletion}</span>
              <strong>{Math.round(stats.completionPct)}%</strong>
              <small>{r.dailyReportBasis}</small>
            </div>
            <div className="reports-legend-row remaining">
              <span className="reports-legend-dot" />
              <span className="reports-legend-label">{r.remainingCompletion}</span>
              <strong>{Math.round(100 - stats.completionPct)}%</strong>
              <small>{r.remainingLabel}</small>
            </div>
          </div>
        </div>
      )}
    </section>
  )

  const renderProjectCard = (row: ProjectReportRow) => (
    <button
      type="button"
      className="reports-compact-card reports-project-card"
      key={row.project.id}
      onClick={() => setDetail({ kind: 'project', id: row.project.id })}
    >
      <div className="reports-project-top">
        <div className="reports-project-identity">
          <h3>{row.project.name}</h3>
          <p className="reports-project-meta">
            {row.project.location || '?'}
            {row.project.department ? ` ? ${row.project.department}` : ''}
          </p>
        </div>
        <div
          className="reports-project-ring"
          style={{ '--ring-pct': `${clampPercent(row.stats.completionPct)}%` } as CSSProperties}
          aria-label={`${Math.round(row.stats.completionPct)}% ${r.completionRate}`}
        >
          <div className="reports-project-ring-inner">
            <strong>{Math.round(row.stats.completionPct)}%</strong>
            <span>{r.completionRate}</span>
          </div>
        </div>
      </div>

      <div className="reports-project-badges">
        <span className={`status-badge status-${row.project.status.toLowerCase()}`}>
          {projectStatusLabel(row.project.status)}
        </span>
        <span className="reports-count-badge">
          {row.stats.total} {d.taskCount}
        </span>
        <span className="reports-count-badge">
          {row.employees.length} {r.employeeCount}
        </span>
        <span className="reports-view-details">{r.viewDetails}</span>
      </div>

      {renderStatsPills(row.stats)}
    </button>
  )

  const renderMyProjectCard = (row: EmployeeProjectView) => {
    const stats = calculateTaskStats(row.tasks)
    const groups = groupedTasks(row.tasks)
    return (
      <button
        type="button"
        className="reports-compact-card reports-project-card"
        key={row.project.id}
        onClick={() => setDetail({ kind: 'myProject', id: row.project.id })}
      >
        <div className="reports-project-top">
          <div className="reports-project-identity">
            <h3>{row.project.name}</h3>
            <p className="reports-project-meta">
              {row.project.location || '?'}
              {row.project.department ? ` ? ${row.project.department}` : ''}
            </p>
          </div>
          <div
            className="reports-project-ring"
            style={{ '--ring-pct': `${clampPercent(stats.completionPct)}%` } as CSSProperties}
            aria-label={`${Math.round(stats.completionPct)}% ${r.completionRate}`}
          >
            <div className="reports-project-ring-inner">
              <strong>{Math.round(stats.completionPct)}%</strong>
              <span>{r.completionRate}</span>
            </div>
          </div>
        </div>

        <div className="reports-project-badges">
          <span className={`status-badge status-${row.project.status.toLowerCase()}`}>
            {projectStatusLabel(row.project.status)}
          </span>
          <span className="reports-count-badge">
            {row.tasks.length} {d.taskCount}
          </span>
          <span className="reports-view-details">{r.viewDetails}</span>
        </div>

        <div className="reports-task-summary">
          <span className="reports-task-pill current">
            {r.currentTasks}: {groups.current.length}
          </span>
          <span className="reports-task-pill pending">
            {r.pendingTasks}: {groups.pending.length}
          </span>
          <span className="reports-task-pill completed">
            {r.completedTasks}: {groups.completed.length}
          </span>
        </div>
      </button>
    )
  }

  const renderLeaderCard = (row: EmployeeReportRow, index: number) => (
    <button
      type="button"
      className={`reports-leader-card ${index < 3 ? `top-${index + 1}` : ''}`}
      key={row.member.id}
      onClick={() => setDetail({ kind: 'employee', id: row.member.id })}
    >
      <span className={`reports-rank-badge ${index < 3 ? `rank-${index + 1}` : ''}`}>
        {index + 1}
      </span>
      <div className="reports-leader-main">
        <strong>{row.member.fullName}</strong>
        <small>{row.member.department || '?'}</small>
        {renderProgress(row.stats.completionPct, 'compact')}
      </div>
      <div className="reports-leader-score">
        <strong>{Math.round(row.stats.completionPct)}%</strong>
        <small>
          {row.stats.done}/{row.stats.total} {d.taskCount}
        </small>
      </div>
    </button>
  )

  const renderProjectDetailModal = (row: ProjectReportRow) => (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card reports-detail-modal">
        <div className="reports-detail-head">
          <div>
            <p className="welcome-eyebrow">{r.projectDetails}</p>
            <h3>{row.project.name}</h3>
            <p className="reports-project-meta">
              {row.project.location || '?'}
              {row.project.department ? ` ? ${row.project.department}` : ''}
            </p>
          </div>
          <button type="button" className="ghost-btn" onClick={() => setDetail(null)}>
            {r.closeDetails}
          </button>
        </div>

        <div className="reports-detail-meta">
          <div className="project-meta-item">
            <span>{d.projectLocation}</span>
            <strong>{row.project.location || '?'}</strong>
          </div>
          <div className="project-meta-item">
            <span>{d.department}</span>
            <strong>{row.project.department || '?'}</strong>
          </div>
          <div className="project-meta-item">
            <span>{d.tasksTotal}</span>
            <strong>{row.stats.total}</strong>
          </div>
          <div className="project-meta-item">
            <span>{r.employeeCount}</span>
            <strong>{row.employees.length}</strong>
          </div>
          <div className="project-meta-item">
            <span>{r.completionRate}</span>
            <strong>{Math.round(row.stats.completionPct)}%</strong>
          </div>
        </div>

        {renderProgress(row.stats.completionPct)}
        {renderStatsPills(row.stats)}

        <h4 className="reports-detail-subtitle">{r.assignedEmployees}</h4>
        {row.employees.length === 0 ? (
          <p className="reports-no-tasks">{r.noEmployees}</p>
        ) : (
          <div className="reports-employee-strip">
            {row.employees.map((employeeRow) => (
              <div className="reports-employee-chip" key={employeeRow.member.id}>
                <span>{employeeRow.member.fullName}</span>
                <small>
                  {employeeRow.stats.done}/{employeeRow.stats.total} ?{' '}
                  {Math.round(employeeRow.stats.completionPct)}%
                </small>
                {renderProgress(employeeRow.stats.completionPct, 'micro')}
              </div>
            ))}
          </div>
        )}

        <h4 className="reports-detail-subtitle">{r.projectsSectionTitle}</h4>
        {row.tasks.length === 0 ? (
          <p className="reports-no-tasks">{r.noTasks}</p>
        ) : (
          renderTaskList(row.tasks, true)
        )}
      </div>
    </div>
  )

  const renderEmployeeDetailModal = (row: EmployeeReportRow) => (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal-card reports-detail-modal">
        <div className="reports-detail-head">
          <div>
            <p className="welcome-eyebrow">{r.employeeDetails}</p>
            <h3>{row.member.fullName}</h3>
            <p className="reports-project-meta">{row.member.department || '?'}</p>
          </div>
          <button type="button" className="ghost-btn" onClick={() => setDetail(null)}>
            {r.closeDetails}
          </button>
        </div>

        <div className="reports-detail-meta">
          <div className="project-meta-item">
            <span>{d.tasksTotal}</span>
            <strong>{row.stats.total}</strong>
          </div>
          <div className="project-meta-item">
            <span>{r.completedTasks}</span>
            <strong>{row.stats.done}</strong>
          </div>
          <div className="project-meta-item">
            <span>{r.tabProjects}</span>
            <strong>{row.projects.length}</strong>
          </div>
          <div className="project-meta-item">
            <span>{r.completionRate}</span>
            <strong>{Math.round(row.stats.completionPct)}%</strong>
          </div>
        </div>

        {renderProgress(row.stats.completionPct)}
        {renderStatsPills(row.stats)}

        <h4 className="reports-detail-subtitle">{r.employeeReportSubtitle}</h4>
        <div className="reports-employee-projects">
          {row.projects.map((projectRow) => (
            <div className="reports-employee-project" key={projectRow.project.id}>
              <div className="reports-employee-project-head">
                <strong>{projectRow.project.name}</strong>
                <span
                  className={`status-badge status-${projectRow.project.status.toLowerCase()}`}
                >
                  {projectStatusLabel(projectRow.project.status)}
                </span>
                <span className="reports-count-badge">
                  {Math.round(projectRow.stats.completionPct)}%
                </span>
              </div>
              {renderProgress(projectRow.stats.completionPct, 'compact')}
              {projectRow.tasks.length === 0 ? (
                <p className="reports-no-tasks">{r.noEmployeeTasks}</p>
              ) : (
                renderTaskList(projectRow.tasks, true)
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  )

  const renderMyProjectDetailModal = (row: EmployeeProjectView) => {
    const stats = calculateTaskStats(row.tasks)
    const groups = groupedTasks(row.tasks)
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-card reports-detail-modal">
          <div className="reports-detail-head">
            <div>
              <p className="welcome-eyebrow">{r.myProjectDetails}</p>
              <h3>{row.project.name}</h3>
              <p className="reports-project-meta">
                {row.project.location || '?'}
                {row.project.department ? ` ? ${row.project.department}` : ''}
              </p>
            </div>
            <button type="button" className="ghost-btn" onClick={() => setDetail(null)}>
              {r.closeDetails}
            </button>
          </div>

          <div className="reports-detail-meta">
            <div className="project-meta-item">
              <span>{d.projectLocation}</span>
              <strong>{row.project.location || '?'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{d.department}</span>
              <strong>{row.project.department || '?'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{d.tasksTotal}</span>
              <strong>{stats.total}</strong>
            </div>
            <div className="project-meta-item">
              <span>{r.completionRate}</span>
              <strong>{Math.round(stats.completionPct)}%</strong>
            </div>
          </div>

          {renderProgress(stats.completionPct)}
          {renderStatsPills(stats)}

          <h4 className="reports-detail-subtitle">{r.projectsSectionTitle}</h4>
          <div className="reports-task-groups">
            {(['current', 'pending', 'completed'] as const).map((key) => (
              <div className="reports-task-group" key={key}>
                <h4>
                  {key === 'current'
                    ? r.currentTasks
                    : key === 'pending'
                      ? r.pendingTasks
                      : r.completedTasks}
                </h4>
                {groups[key].length === 0 ? (
                  <p className="reports-group-empty">?</p>
                ) : (
                  renderTaskList(groups[key], true)
                )}
              </div>
            ))}
          </div>
        </div>
      </div>
    )
  }

  const renderEmployeeView = () => (
    <>
      {renderTabs(
        [
          { key: 'overview', label: r.tabOverview },
          { key: 'projects', label: r.tabProjects },
        ],
        employeeTab,
        (key) => setEmployeeTab(key as 'overview' | 'projects'),
      )}

      {employeeTab === 'overview' ? (
        <>
          {renderKpiGrid([
            { label: r.kpiProjects, value: employeeKpis.projects },
            { label: r.kpiTasks, value: employeeKpis.total },
            { label: r.kpiCurrent, value: employeeKpis.current, modifier: 'current' },
            { label: r.kpiPending, value: employeeKpis.pending, modifier: 'pending' },
            { label: r.kpiCompleted, value: employeeKpis.done, modifier: 'completed' },
          ])}
          {renderPerformance(employeeKpis, r.performanceTitle, r.performanceSubtitle)}
        </>
      ) : (
        <section className="users-panel">
          <div className="panel-header">
            <div>
              <h2>{r.projectsSectionTitle}</h2>
              <p>{r.projectsSectionSubtitle}</p>
            </div>
            <span className="missions-count-pill">{myTasksByProject.length}</span>
          </div>

          {myTasksByProject.length === 0 ? (
            <div className="reports-empty reports-empty-compact">
              <p>{r.noProjects}</p>
            </div>
          ) : (
            <div className="reports-project-list">
              {myTasksByProject.map(renderMyProjectCard)}
            </div>
          )}
        </section>
      )}
    </>
  )

  const renderDailyReportLog = () => (
    <section className="users-panel reports-daily-log-panel">
      <div className="panel-header">
        <div>
          <h2>{r.dailyReportsTitle}</h2>
          <p>{r.dailyReportsSubtitle}</p>
        </div>
        <span className="missions-count-pill">
          {dailyReportGroups.reduce((total, group) => total + group.entries.length, 0)}
        </span>
      </div>

      {dailyReportGroups.length === 0 ? (
        <div className="reports-empty reports-empty-compact">
          <p>{r.noDailyReports}</p>
        </div>
      ) : (
        <div className="reports-daily-groups">
          {dailyReportGroups.map((group) => (
            <article className="reports-daily-group" key={group.date}>
              <div className="reports-daily-date">
                <strong>{formatDate(group.date)}</strong>
                <span>
                  {group.entries.length} {r.dailyReportsCount}
                </span>
              </div>
              <ul className="reports-daily-list">
                {group.entries.map((entry) => (
                  <li className="reports-daily-item" key={entry.report.id}>
                    <div className="reports-daily-employee">
                      <strong>{entry.employeeName}</strong>
                      <small>{entry.department || '—'}</small>
                      {renderProgress(entry.report.completionPercent, 'micro')}
                    </div>
                    <div className="reports-daily-details">
                      <div className="reports-daily-context">
                        <span className="reports-daily-project">{entry.project.name}</span>
                        <strong>{entry.task.title}</strong>
                        <span className={`reports-status-chip ${entry.task.status.toLowerCase()}`}>
                          {taskStatusLabel(entry.task.status)}
                        </span>
                      </div>
                      <p>{entry.report.summary}</p>
                    </div>
                    <div className="reports-daily-progress">
                      <span>{Math.round(clampPercent(entry.report.completionPercent))}%</span>
                      <small>{r.reportProgressLabel}</small>
                    </div>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </div>
      )}
    </section>
  )

  const renderManagementView = () => (
    <>
      {renderTabs(
        [
          { key: 'overview', label: r.tabOverview },
          { key: 'projects', label: r.tabProjects },
          { key: 'employees', label: r.tabEmployees },
          { key: 'daily', label: r.tabDaily },
        ],
        managementTab,
        (key) => setManagementTab(key as ReportTab),
      )}

      {managementTab === 'overview' && (
        <>
          {renderKpiGrid([
            { label: r.kpiProjects, value: managementKpis.projects },
            {
              label: r.kpiInProgressProjects,
              value: managementKpis.inProgressProjects,
              modifier: 'current',
            },
            {
              label: r.kpiCompletedProjects,
              value: managementKpis.completedProjects,
              modifier: 'completed',
            },
            { label: r.kpiEmployees, value: managementKpis.employees },
            {
              label: r.overallCompletion,
              value: `${Math.round(managementKpis.completionPct)}%`,
              modifier: 'completed',
            },
          ])}
          {renderPerformance(
            managementKpis,
            r.managementPerformanceTitle,
            r.managementPerformanceSubtitle,
          )}
        </>
      )}

      {managementTab === 'projects' && (
        <section className="users-panel">
          <div className="panel-header">
            <span className="missions-count-pill">{managementKpis.projects}</span>
          </div>

          {managementRows.length === 0 ? (
            <div className="reports-empty reports-empty-compact">
              <p>{r.noProjects}</p>
            </div>
          ) : (
            <div className="reports-project-list">
              {managementRows.map(renderProjectCard)}
            </div>
          )}
        </section>
      )}

      {managementTab === 'employees' && (
        <section className="users-panel">
          <div className="panel-header">
            <div>
              <h2>{r.employeeReportTitle}</h2>
              <p>{r.employeeReportSubtitle}</p>
            </div>
            <span className="missions-count-pill">{managementKpis.employees}</span>
          </div>

          {leaderboardRows.length === 0 ? (
            <div className="reports-empty reports-empty-compact">
              <p>{r.noEmployees}</p>
            </div>
          ) : (
            <div className="reports-leaderboard">
              {leaderboardRows.map(renderLeaderCard)}
            </div>
          )}
        </section>
      )}

      {managementTab === 'daily' && renderDailyReportLog()}
    </>
  )

  return (
    <div className="dash-shell home-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main home-main">
        <section className="home-hero reports-hero">
          <div className="reports-heading">
            <p className="welcome-eyebrow">{isEmployee ? r.employeeBadge : r.badge}</p>
            <h1>{isEmployee ? r.employeeTitle : r.title}</h1>
            <p className="home-hero-subtitle">{isEmployee ? r.employeeSubtitle : r.subtitle}</p>
          </div>
          {signedIn ? (
            <button type="button" className="ghost-btn" onClick={() => void load()}>
              {t.missions.refreshBtn}
            </button>
          ) : (
            <span className="reports-badge">{r.badge}</span>
          )}
        </section>

        {error && <div className="missions-alert error">{error}</div>}

        {!signedIn ? (
          <section className="users-panel reports-panel">
            <div className="reports-empty">
              <span className="reports-empty-icon" aria-hidden="true">
                ▤
              </span>
              <h2>{r.signInRequiredTitle}</h2>
              <p>{r.signInRequiredBody}</p>
              <div className="reports-actions">
                <button
                  type="button"
                  className="primary-btn"
                  onClick={() => onNavigate('dashboard')}
                >
                  {r.signInBtn}
                </button>
              </div>
            </div>
          </section>
        ) : loading ? (
          <section className="users-panel reports-panel">
            <div className="reports-empty">
              <p>{r.loading}</p>
            </div>
          </section>
        ) : isEmployee ? (
          renderEmployeeView()
        ) : isManagement ? (
          renderManagementView()
        ) : (
          <section className="users-panel reports-panel">
            <div className="reports-empty">
              <p>{t.errors.UNKNOWN}</p>
            </div>
          </section>
        )}
      </main>

      {selectedProjectRow && renderProjectDetailModal(selectedProjectRow)}
      {selectedEmployeeRow && renderEmployeeDetailModal(selectedEmployeeRow)}
      {selectedMyProjectRow && renderMyProjectDetailModal(selectedMyProjectRow)}
    </div>
  )
}
