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

  const renderEmployeeView = () => (
    <>
      <section className="reports-kpi-grid">
        <div className="reports-kpi-card">
          <span className="reports-kpi-label">{r.kpiProjects}</span>
          <strong className="reports-kpi-value">{employeeKpis.projects}</strong>
        </div>
        <div className="reports-kpi-card">
          <span className="reports-kpi-label">{r.kpiTasks}</span>
          <strong className="reports-kpi-value">{employeeKpis.total}</strong>
        </div>
        <div className="reports-kpi-card current">
          <span className="reports-kpi-label">{r.kpiCurrent}</span>
          <strong className="reports-kpi-value">{employeeKpis.current}</strong>
        </div>
        <div className="reports-kpi-card pending">
          <span className="reports-kpi-label">{r.kpiPending}</span>
          <strong className="reports-kpi-value">{employeeKpis.pending}</strong>
        </div>
        <div className="reports-kpi-card completed">
          <span className="reports-kpi-label">{r.kpiCompleted}</span>
          <strong className="reports-kpi-value">{employeeKpis.done}</strong>
        </div>
      </section>

      <section className="users-panel reports-performance-panel">
        <div className="panel-header">
          <div>
            <h2>{r.performanceTitle}</h2>
            <p>{r.performanceSubtitle}</p>
          </div>
          <span className="reports-count-badge">{r.chartBreakdown}</span>
        </div>

        {employeeKpis.total === 0 ? (
          <div className="reports-empty reports-empty-compact">
            <p>{r.noTasksForChart}</p>
          </div>
        ) : (
          <div className="reports-performance-body">
            <div
              className="reports-donut completion-only"
              style={{ '--done-pct': `${employeeKpis.completionPct}%` } as CSSProperties}
            >
              <div className="reports-donut-inner">
                <strong>{Math.round(employeeKpis.completionPct)}%</strong>
                <span>{r.completionRate}</span>
              </div>
            </div>

            <div className="reports-performance-legend">
              <div className="reports-legend-row completed">
                <span className="reports-legend-dot" />
                <span className="reports-legend-label">{r.reportedCompletion}</span>
                <strong>{Math.round(employeeKpis.completionPct)}%</strong>
                <small>{r.dailyReportBasis}</small>
              </div>
              <div className="reports-legend-row remaining">
                <span className="reports-legend-dot" />
                <span className="reports-legend-label">{r.remainingCompletion}</span>
                <strong>{Math.round(100 - employeeKpis.completionPct)}%</strong>
                <small>{r.remainingLabel}</small>
              </div>
            </div>
          </div>
        )}
      </section>

      <section className="users-panel">
        <div className="panel-header">
          <div>
            <h2>{r.projectsSectionTitle}</h2>
            <p>{r.projectsSectionSubtitle}</p>
          </div>
          <span className="missions-count-pill">{employeeKpis.projects}</span>
        </div>

        {myTasksByProject.length === 0 ? (
          <div className="reports-empty reports-empty-compact">
            <p>{r.noProjects}</p>
          </div>
        ) : (
          <div className="reports-project-list">
            {myTasksByProject.map(({ project, tasks }) => {
              const groups = groupedTasks(tasks)
              const stats = calculateTaskStats(tasks)
              return (
                <article className="reports-project-card" key={project.id}>
                  <div className="reports-project-head">
                    <div>
                      <div className="reports-project-badges">
                        <span className={`status-badge status-${project.status.toLowerCase()}`}>
                          {projectStatusLabel(project.status)}
                        </span>
                        <span className="reports-count-badge">
                          {tasks.length} {d.taskCount}
                        </span>
                      </div>
                      <h3>{project.name}</h3>
                      <p className="reports-project-meta">
                        {project.location || '—'}
                        {project.department ? ` • ${project.department}` : ''}
                      </p>
                    </div>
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

                  {renderProgress(stats.completionPct)}

                  {tasks.length === 0 ? (
                    <p className="reports-no-tasks">{r.noTasks}</p>
                  ) : (
                    <div className="reports-task-groups">
                      {([
                        ['current', groups.current],
                        ['pending', groups.pending],
                        ['completed', groups.completed],
                      ] as const).map(([key, group]) => (
                        <div className="reports-task-group" key={key}>
                          <h4>
                            {key === 'current'
                              ? r.currentTasks
                              : key === 'pending'
                                ? r.pendingTasks
                                : r.completedTasks}
                          </h4>
                          {group.length === 0 ? (
                            <p className="reports-group-empty">—</p>
                          ) : (
                            renderTaskList(group)
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </article>
              )
            })}
          </div>
        )}
      </section>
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
      <section className="reports-kpi-grid">
        <div className="reports-kpi-card">
          <span className="reports-kpi-label">{r.kpiProjects}</span>
          <strong className="reports-kpi-value">{managementKpis.projects}</strong>
        </div>
        <div className="reports-kpi-card current">
          <span className="reports-kpi-label">{r.kpiInProgressProjects}</span>
          <strong className="reports-kpi-value">{managementKpis.inProgressProjects}</strong>
        </div>
        <div className="reports-kpi-card completed">
          <span className="reports-kpi-label">{r.kpiCompletedProjects}</span>
          <strong className="reports-kpi-value">{managementKpis.completedProjects}</strong>
        </div>
        <div className="reports-kpi-card">
          <span className="reports-kpi-label">{r.kpiEmployees}</span>
          <strong className="reports-kpi-value">{managementKpis.employees}</strong>
        </div>
        <div className="reports-kpi-card completed">
          <span className="reports-kpi-label">{r.overallCompletion}</span>
          <strong className="reports-kpi-value">{Math.round(managementKpis.completionPct)}%</strong>
        </div>
      </section>

      <section className="users-panel reports-performance-panel">
        <div className="panel-header">
          <div>
            <h2>{r.managementPerformanceTitle}</h2>
            <p>{r.managementPerformanceSubtitle}</p>
          </div>
          <span className="reports-count-badge">{r.chartBreakdown}</span>
        </div>

        {managementKpis.total === 0 ? (
          <div className="reports-empty reports-empty-compact">
            <p>{r.noTasksForChart}</p>
          </div>
        ) : (
          <div className="reports-performance-body">
            <div
              className="reports-donut completion-only"
              style={{ '--done-pct': `${managementKpis.completionPct}%` } as CSSProperties}
            >
              <div className="reports-donut-inner">
                <strong>{Math.round(managementKpis.completionPct)}%</strong>
                <span>{r.completionRate}</span>
              </div>
            </div>

            <div className="reports-performance-legend">
              <div className="reports-legend-row completed">
                <span className="reports-legend-dot" />
                <span className="reports-legend-label">{r.reportedCompletion}</span>
                <strong>{Math.round(managementKpis.completionPct)}%</strong>
                <small>{r.dailyReportBasis}</small>
              </div>
              <div className="reports-legend-row remaining">
                <span className="reports-legend-dot" />
                <span className="reports-legend-label">{r.remainingCompletion}</span>
                <strong>{Math.round(100 - managementKpis.completionPct)}%</strong>
                <small>{r.remainingLabel}</small>
              </div>
            </div>
          </div>
        )}
      </section>

      {renderDailyReportLog()}

      <section className="users-panel">
        <div className="panel-header">
          <div>
            <h2>{r.managementProjectsTitle}</h2>
            <p>{r.managementProjectsSubtitle}</p>
          </div>
          <span className="missions-count-pill">{managementKpis.projects}</span>
        </div>

        {managementRows.length === 0 ? (
          <div className="reports-empty reports-empty-compact">
            <p>{r.noProjects}</p>
          </div>
        ) : (
          <div className="reports-project-list">
            {managementRows.map((row) => (
              <article
                className={`reports-project-card ${row.project.status === 'InProgress' ? 'priority' : ''}`}
                key={row.project.id}
              >
                <div className="reports-project-head">
                  <div>
                    <div className="reports-project-badges">
                      <span className={`status-badge status-${row.project.status.toLowerCase()}`}>
                        {projectStatusLabel(row.project.status)}
                      </span>
                      {row.project.status === 'InProgress' && (
                        <span className="reports-priority-badge">{r.priorityInProgress}</span>
                      )}
                      <span className="reports-count-badge">
                        {row.stats.total} {d.taskCount}
                      </span>
                      <span className="reports-count-badge">
                        {row.employees.length} {r.employeeCount}
                      </span>
                    </div>
                    <h3>{row.project.name}</h3>
                    <p className="reports-project-meta">
                      {row.project.location || '—'}
                      {row.project.department ? ` • ${row.project.department}` : ''}
                    </p>
                  </div>
                  <div className="reports-project-completion">
                    <strong>{Math.round(row.stats.completionPct)}%</strong>
                    <span>{r.projectCompletion}</span>
                  </div>
                </div>

                {renderProgress(row.stats.completionPct)}
                {renderStatsPills(row.stats)}

                {row.employees.length > 0 && (
                  <div className="reports-employee-strip">
                    {row.employees.map((employeeRow) => (
                      <div className="reports-employee-chip" key={employeeRow.member.id}>
                        <span>{employeeRow.member.fullName}</span>
                        <small>
                          {employeeRow.stats.done}/{employeeRow.stats.total} •{' '}
                          {Math.round(employeeRow.stats.completionPct)}%
                        </small>
                        {renderProgress(employeeRow.stats.completionPct, 'micro')}
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="users-panel">
        <div className="panel-header">
          <div>
            <h2>{r.employeeReportTitle}</h2>
            <p>{r.employeeReportSubtitle}</p>
          </div>
          <span className="missions-count-pill">{managementKpis.employees}</span>
        </div>

        {employeeRows.length === 0 ? (
          <div className="reports-empty reports-empty-compact">
            <p>{r.noEmployees}</p>
          </div>
        ) : (
          <div className="reports-employee-list">
            {employeeRows.map((employeeRow) => (
              <article className="reports-employee-card" key={employeeRow.member.id}>
                <div className="reports-employee-head">
                  <div>
                    <strong>{employeeRow.member.fullName}</strong>
                    <small>{employeeRow.member.department}</small>
                  </div>
                  <div className="reports-employee-overall">
                    <strong>{Math.round(employeeRow.stats.completionPct)}%</strong>
                    <span>{r.completionRate}</span>
                  </div>
                </div>

                {renderProgress(employeeRow.stats.completionPct)}
                {renderStatsPills(employeeRow.stats)}

                <div className="reports-employee-projects">
                  {employeeRow.projects.map((projectRow) => (
                    <div className="reports-employee-project" key={projectRow.project.id}>
                      <div className="reports-employee-project-head">
                        <strong>{projectRow.project.name}</strong>
                        <span className={`status-badge status-${projectRow.project.status.toLowerCase()}`}>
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
              </article>
            ))}
          </div>
        )}
      </section>
    </>
  )

  return (
    <div className="dash-shell home-shell">
      <header className="dash-topbar">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">{t.brandName}</span>
          <span className="brand-sub">{t.navReports}</span>
        </div>

        <div className="topbar-actions">
          {user && (
            <div className="user-chip">
              <span className="user-chip-name">{user.fullName}</span>
              <span className="user-chip-sub" dir="ltr">
                @{user.username}
              </span>
            </div>
          )}
          <button type="button" className="ghost-btn" onClick={() => onNavigate('home')}>
            {t.navHome}
          </button>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('dashboard')}>
            {t.navDashboard}
          </button>
          {isManagement && (
            <button type="button" className="ghost-btn" onClick={() => onNavigate('employees')}>
              {t.navEmployees}
            </button>
          )}
          <button type="button" className="ghost-btn" onClick={onToggleLang}>
            {t.switchLang}
          </button>
          {user && (
            <button type="button" className="logout-btn" onClick={onSignOut}>
              {t.home.signOut}
            </button>
          )}
        </div>
      </header>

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
    </div>
  )
}
