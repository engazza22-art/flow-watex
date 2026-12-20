import { AppTopbar } from './AppTopbar'
import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react'
import { translateError, translations } from '../i18n/translations'
import { printReportDocument } from '../utils/printReport'
import {
  ApiError,
  addTaskCommentApi,
  approveTaskDailyReportApi,
  fetchMissionsApi,
  fetchProjectsApi,
} from '../services/api'
import type {
  AppRoute,
  Language,
  Mission,
  MissionStatus,
  Project,
  ProjectMember,
  ProjectTask,
  TaskAssignee,
  TaskCommentPriority,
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

const ARABIC_PROJECT_ORDINALS = [
  'المشروع الأول',
  'المشروع الثاني',
  'المشروع الثالث',
  'المشروع الرابع',
  'المشروع الخامس',
  'المشروع السادس',
  'المشروع السابع',
  'المشروع الثامن',
  'المشروع التاسع',
  'المشروع العاشر',
  'المشروع الحادي عشر',
  'المشروع الثاني عشر',
  'المشروع الثالث عشر',
  'المشروع الرابع عشر',
  'المشروع الخامس عشر',
  'المشروع السادس عشر',
  'المشروع السابع عشر',
  'المشروع الثامن عشر',
  'المشروع التاسع عشر',
  'المشروع العشرون',
]

function getProjectOrdinalLabel(index: number, lang: Language): string {
  const n = index + 1
  if (lang === 'ar') {
    return ARABIC_PROJECT_ORDINALS[index] ?? `المشروع رقم ${n}`
  }
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 13) return `${n}th Project`
  switch (n % 10) {
    case 1:
      return `${n}st Project`
    case 2:
      return `${n}nd Project`
    case 3:
      return `${n}rd Project`
    default:
      return `${n}th Project`
  }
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
  const [missions, setMissions] = useState<Mission[]>([])
  const [missionStatusFilter, setMissionStatusFilter] = useState<'All' | MissionStatus>('All')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  type ReportTab = 'overview' | 'projects' | 'employees' | 'daily' | 'missions'
  type ReportDetail =
    | { kind: 'project'; id: string }
    | { kind: 'employee'; id: string }
    | { kind: 'myProject'; id: string }
    | { kind: 'mission'; id: string }
    | null

  const [managementTab, setManagementTab] = useState<ReportTab>('overview')
  const [employeeTab, setEmployeeTab] = useState<'overview' | 'projects' | 'missions'>('overview')
  const [detail, setDetail] = useState<ReportDetail>(null)
  const [selectedTaskRef, setSelectedTaskRef] = useState<{
    projectId: string
    taskId: string
  } | null>(null)
  const [commentText, setCommentText] = useState('')
  const [commentPriority, setCommentPriority] = useState<TaskCommentPriority>('High')
  const [commentError, setCommentError] = useState<string | null>(null)
  const [commentNotice, setCommentNotice] = useState<string | null>(null)
  const [savingComment, setSavingComment] = useState(false)
  const [selectedDailyReportRef, setSelectedDailyReportRef] = useState<{
    projectId: string
    taskId: string
    reportId: string
  } | null>(null)
  const [approvingReportId, setApprovingReportId] = useState<string | null>(null)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!token) return
    setLoading(true)
    setError(null)
    try {
      const [projectList, missionList] = await Promise.all([
        fetchProjectsApi(token),
        fetchMissionsApi(token),
      ])
      setProjects(projectList)
      setMissions(missionList)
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

  const getTaskAssignees = (task: ProjectTask): TaskAssignee[] => {
    if (task.assignees && task.assignees.length > 0) {
      return task.assignees
    }
    if (task.employeeName?.trim()) {
      return [{ id: task.employeeId, fullName: task.employeeName, department: '' }]
    }
    return []
  }

  const priorityLabel = (priority: TaskCommentPriority) => {
    if (priority === 'Urgent') return r.taskCommentPriorityUrgent
    if (priority === 'High') return r.taskCommentPriorityHigh
    return r.taskCommentPriorityNormal
  }

  const formatDateTime = (iso: string) => {
    const date = new Date(iso)
    if (Number.isNaN(date.getTime())) return '—'
    return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(date)
  }

  const openTaskDetail = (projectId: string, taskId: string) => {
    setSelectedTaskRef({ projectId, taskId })
    setCommentText('')
    setCommentPriority('High')
    setCommentError(null)
    setCommentNotice(null)
    setApprovalError(null)
    setApprovalNotice(null)
  }

  const openDailyReportDetail = (projectId: string, taskId: string, reportId: string) => {
    setSelectedDailyReportRef({ projectId, taskId, reportId })
    setApprovalError(null)
    setApprovalNotice(null)
  }

  const handleApproveReport = async (
    projectId: string,
    taskId: string,
    reportId: string,
  ) => {
    if (!token) return
    setApprovingReportId(reportId)
    setApprovalError(null)
    setApprovalNotice(null)
    try {
      const updatedTask = await approveTaskDailyReportApi(token, projectId, taskId, reportId)
      setProjects((prev) =>
        prev.map((item) =>
          item.id !== projectId
            ? item
            : {
                ...item,
                tasks: item.tasks.map((existing) =>
                  existing.id === updatedTask.id ? updatedTask : existing,
                ),
              },
        ),
      )
      setApprovalNotice(r.reportApprovedNotice)
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setApprovalError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.REPORT_APPROVE_FAILED,
      )
    } finally {
      setApprovingReportId(null)
    }
  }

  const handleSubmitTaskComment = async (project: Project, task: ProjectTask) => {
    if (!token) return
    const trimmed = commentText.trim()
    if (trimmed.length < 2) {
      setCommentError(t.errors.INVALID_COMMENT_CONTENT)
      setCommentNotice(null)
      return
    }

    setSavingComment(true)
    setCommentError(null)
    setCommentNotice(null)
    try {
      const updatedTask = await addTaskCommentApi(token, project.id, task.id, {
        content: trimmed,
        priority: commentPriority,
      })
      setProjects((prev) =>
        prev.map((item) =>
          item.id !== project.id
            ? item
            : {
                ...item,
                tasks: item.tasks.map((existing) =>
                  existing.id === updatedTask.id ? updatedTask : existing,
                ),
              },
        ),
      )
      setCommentText('')
      const assignees = getTaskAssignees(updatedTask)
      setCommentNotice(
        assignees.length > 0 ? r.taskCommentSaved : r.taskCommentSavedNoAssignees,
      )
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      setCommentError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.TASK_COMMENT_FAILED,
      )
    } finally {
      setSavingComment(false)
    }
  }

  const renderTaskList = (tasks: ProjectTask[], compact = false, projectId?: string) => (
    <ul className={`reports-task-list ${compact ? 'reports-task-list-compact' : ''}`}>
      {tasks.map((task) => {
        const assignees = getTaskAssignees(task)
        const commentsCount = task.comments?.length ?? 0
        const hasUrgentComment = (task.comments ?? []).some(
          (comment) => comment.priority === 'Urgent' || comment.priority === 'High',
        )
        const canOpen = Boolean(projectId)

        const content = (
          <>
            <div className="reports-task-main">
              <div className="reports-task-title-row">
                <strong>{task.title}</strong>
                {commentsCount > 0 && (
                  <span
                    className={`reports-task-comments-badge ${hasUrgentComment ? 'priority' : ''}`}
                  >
                    💬 {commentsCount} {r.taskCommentsCount}
                  </span>
                )}
              </div>
              {task.description && <p>{task.description}</p>}
              <div className="reports-task-assignees">
                {assignees.length === 0 ? (
                  <span className="reports-task-assignee-chip empty">{r.unassignedTask}</span>
                ) : (
                  assignees.map((assignee) => (
                    <span
                      key={`${task.id}-${assignee.id || assignee.fullName}`}
                      className="reports-task-assignee-chip"
                    >
                      👤 {assignee.fullName}
                    </span>
                  ))
                )}
              </div>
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
              {canOpen && <span className="reports-task-open-hint">{r.openTaskAction}</span>}
            </div>
          </>
        )

        return (
          <li key={task.id} className={canOpen ? 'reports-task-item-wrap' : undefined}>
            {canOpen ? (
              <button
                type="button"
                className="reports-task-item clickable"
                onClick={() => openTaskDetail(projectId!, task.id)}
              >
                {content}
              </button>
            ) : (
              <div className="reports-task-item">{content}</div>
            )}
          </li>
        )
      })}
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
  const selectedMission =
    detail?.kind === 'mission'
      ? missions.find((mission) => mission.id === detail.id) ?? null
      : null

  const missionProgressPercent = (mission: Mission) => {
    if (mission.tasks.length > 0) {
      const doneCount = mission.tasks.filter((task) => task.isCompleted).length
      return clampPercent((doneCount / mission.tasks.length) * 100)
    }
    return mission.status === 'Completed' ? 100 : 0
  }

  const filteredMissions = useMemo(() => {
    const priority: Record<MissionStatus, number> = {
      InProgress: 0,
      Scheduled: 1,
      Completed: 2,
      Cancelled: 3,
    }
    return missions
      .filter((mission) =>
        missionStatusFilter === 'All' ? true : mission.status === missionStatusFilter,
      )
      .slice()
      .sort(
        (a, b) =>
          priority[a.status] - priority[b.status] ||
          b.scheduledAt.localeCompare(a.scheduledAt),
      )
  }, [missionStatusFilter, missions])
  const selectedTaskContext = useMemo(() => {
    if (!selectedTaskRef) return null
    const project = projects.find((item) => item.id === selectedTaskRef.projectId)
    if (!project) return null
    const task = project.tasks.find((item) => item.id === selectedTaskRef.taskId)
    if (!task) return null
    return { project, task }
  }, [projects, selectedTaskRef])
  const selectedDailyReportContext = useMemo(() => {
    if (!selectedDailyReportRef) return null
    const project = projects.find((item) => item.id === selectedDailyReportRef.projectId)
    if (!project) return null
    const task = project.tasks.find((item) => item.id === selectedDailyReportRef.taskId)
    if (!task) return null
    const report = (task.dailyReports ?? []).find(
      (item) => item.id === selectedDailyReportRef.reportId,
    )
    if (!report) return null
    const member = project.employees.find((employee) => employee.id === report.userId)
    const assignee = (task.assignees ?? []).find((item) => item.id === report.userId)
    return {
      project,
      task,
      report,
      employeeName: member?.fullName || assignee?.fullName || report.userName,
      department: member?.department || assignee?.department || '',
    }
  }, [projects, selectedDailyReportRef])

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

  const handlePrintProjectsReport = () => {
    printReportDocument({
      lang,
      title: r.printProjectsBtn,
      subtitle: r.managementProjectsSubtitle,
      meta: [
        { label: r.kpiProjects, value: managementKpis.projects },
        { label: r.kpiEmployees, value: managementKpis.employees },
        { label: r.overallCompletion, value: `${Math.round(managementKpis.completionPct)}%` },
      ],
      sections: [
        {
          columns:
            lang === 'ar'
              ? [
                  'الترتيب',
                  'اسم المشروع',
                  'الموقع / القسم',
                  'الحالة',
                  'تاريخ البداية',
                  'تاريخ التسليم',
                  'الموظفون المسجلون',
                  'نسبة الإنجاز',
                ]
              : [
                  '#',
                  'Project',
                  'Location / Dept',
                  'Status',
                  'Start',
                  'Delivery',
                  'Registered employees',
                  'Completion',
                ],
          rows: managementRows.map((row, index) => [
            getProjectOrdinalLabel(index, lang),
            row.project.name,
            [row.project.location, row.project.department].filter(Boolean).join(' · ') || '—',
            projectStatusLabel(row.project.status),
            formatDate(row.project.startDate),
            formatDate(row.project.deliveryDate),
            row.employees
              .map((employee) => employee.member.fullName)
              .join(lang === 'ar' ? '، ' : ', ') || '—',
            `${Math.round(row.stats.completionPct)}%`,
          ]),
          emptyText: r.noProjects,
        },
      ],
    })
  }

  const handlePrintEmployeesReport = () => {
    printReportDocument({
      lang,
      title: r.printEmployeesBtn,
      subtitle: r.employeeReportSubtitle,
      meta: [
        { label: r.kpiEmployees, value: managementKpis.employees },
        { label: r.kpiTasks, value: managementKpis.total },
        { label: r.overallCompletion, value: `${Math.round(managementKpis.completionPct)}%` },
      ],
      sections: [
        {
          columns:
            lang === 'ar'
              ? [
                  'الترتيب',
                  'اسم الموظف',
                  'القسم',
                  'المشاريع المسجلة',
                  'حالية',
                  'معلقة',
                  'مكتملة',
                  'الإجمالي',
                  'نسبة الإنجاز',
                ]
              : [
                  'Rank',
                  'Employee',
                  'Department',
                  'Projects',
                  'Current',
                  'Pending',
                  'Completed',
                  'Total',
                  'Completion',
                ],
          rows: leaderboardRows.map((row, index) => [
            index + 1,
            row.member.fullName,
            row.member.department || '—',
            row.projects.map((p) => p.project.name).join('\n') || '—',
            row.stats.current,
            row.stats.pending,
            row.stats.done,
            row.stats.total,
            `${Math.round(row.stats.completionPct)}%`,
          ]),
          emptyText: r.noEmployees,
        },
      ],
    })
  }

  const handlePrintDailyByEmployeeReport = () => {
    const allEntries = dailyReportGroups.flatMap((group) => group.entries)
    const byEmployee = new Map<
      string,
      { employeeName: string; department: string; entries: DailyReportEntry[] }
    >()
    allEntries.forEach((entry) => {
      const key = `${entry.employeeName}__${entry.department}`
      const existing = byEmployee.get(key)
      if (existing) {
        existing.entries.push(entry)
      } else {
        byEmployee.set(key, {
          employeeName: entry.employeeName,
          department: entry.department,
          entries: [entry],
        })
      }
    })

    const employeeSections = Array.from(byEmployee.values())
      .sort((a, b) =>
        a.employeeName.localeCompare(b.employeeName, lang === 'ar' ? 'ar' : 'en'),
      )
      .map((group) => ({
        title: `${group.employeeName}${group.department ? ` — ${group.department}` : ''}`,
        subtitle: `${group.entries.length} ${r.dailyReportsCount}`,
        columns:
          lang === 'ar'
            ? ['التاريخ', 'المشروع', 'المهمة', 'الإنجاز', 'الملخص', 'الاعتماد']
            : ['Date', 'Project', 'Task', 'Progress', 'Summary', 'Approval'],
        rows: group.entries.map((entry) => [
          formatDate(entry.report.reportDate),
          entry.project.name,
          entry.task.title,
          `${Math.round(clampPercent(entry.report.completionPercent))}%`,
          entry.report.summary || '—',
          entry.report.completionPercent >= 100
            ? entry.report.isApproved
              ? r.reportApprovalApproved
              : r.reportApprovalPending
            : '—',
        ]),
      }))

    printReportDocument({
      lang,
      title: r.printDailyBtn,
      subtitle: r.dailyReportsSubtitle,
      meta: [
        { label: r.kpiEmployees, value: byEmployee.size },
        { label: r.dailyReportsTitle, value: allEntries.length },
      ],
      sections:
        employeeSections.length > 0
          ? employeeSections
          : [
              {
                columns: [],
                rows: [],
                emptyText: r.noDailyReports,
              },
            ],
    })
  }

  const handlePrintActiveMissionsReport = () => {
    const activeAndScheduled = missions
      .filter((m) => m.status === 'InProgress' || m.status === 'Scheduled')
      .slice()
      .sort((a, b) => {
        if (a.status !== b.status) return a.status === 'InProgress' ? -1 : 1
        return a.scheduledAt.localeCompare(b.scheduledAt)
      })

    printReportDocument({
      lang,
      title: r.printMissionsBtn,
      subtitle: r.kpiInProgressMissions,
      meta: [
        { label: r.kpiInProgressMissions, value: activeAndScheduled.length },
        {
          label: t.missions.statusLabels.InProgress,
          value: activeAndScheduled.filter((m) => m.status === 'InProgress').length,
        },
        {
          label: t.missions.statusLabels.Scheduled,
          value: activeAndScheduled.filter((m) => m.status === 'Scheduled').length,
        },
      ],
      sections: [
        {
          columns:
            lang === 'ar'
              ? [
                  '#',
                  'المأمورية',
                  'الموظف المكلف',
                  'الموقع',
                  'الموعد',
                  'المشروع / العميل',
                  'الحالة',
                  'المهام',
                  'البريف',
                ]
              : [
                  '#',
                  'Mission',
                  'Employee',
                  'Location',
                  'Scheduled',
                  'Project / Client',
                  'Status',
                  'Tasks',
                  'Brief',
                ],
          rows: activeAndScheduled.map((mission, index) => {
            const doneTasks = mission.tasks.filter((task) => task.isCompleted).length
            const projectClient = [
              mission.projectName,
              mission.clientName,
              mission.clientContact,
            ]
              .filter(Boolean)
              .join(' · ')
            return [
              index + 1,
              mission.title || mission.projectName || mission.location,
              [mission.employeeName, mission.employeeDepartment].filter(Boolean).join(' · '),
              mission.location || '—',
              formatDateTime(mission.scheduledAt),
              projectClient || '—',
              t.missions.statusLabels[mission.status],
              `${doneTasks}/${mission.tasks.length}`,
              mission.brief || '—',
            ]
          }),
          emptyText: r.noMissionsReport,
        },
      ],
    })
  }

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

  const renderProjectCard = (row: ProjectReportRow, index: number) => (
    <button
      type="button"
      className="reports-compact-card reports-project-card"
      key={row.project.id}
      onClick={() => setDetail({ kind: 'project', id: row.project.id })}
    >
      <div className="reports-project-top">
        <div className="reports-project-identity">
          <div className="reports-project-title-row">
            <span className="reports-project-number-badge">
              <span className="reports-project-number-num">{index + 1}</span>
              <span>{getProjectOrdinalLabel(index, lang)}</span>
            </span>
          </div>
          <h3>{row.project.name}</h3>
          <p className="reports-project-meta">
            {row.project.location || '—'}
            {row.project.department ? ` · ${row.project.department}` : ''}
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

  const renderMyProjectCard = (row: EmployeeProjectView, index: number) => {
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
            <div className="reports-project-title-row">
              <span className="reports-project-number-badge">
                <span className="reports-project-number-num">{index + 1}</span>
                <span>{getProjectOrdinalLabel(index, lang)}</span>
              </span>
            </div>
            <h3>{row.project.name}</h3>
            <p className="reports-project-meta">
              {row.project.location || '—'}
              {row.project.department ? ` · ${row.project.department}` : ''}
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

        <h4 className="reports-detail-subtitle">{r.taskSectionLabel}</h4>
        {row.tasks.length === 0 ? (
          <p className="reports-no-tasks">{r.noTasks}</p>
        ) : (
          renderTaskList(row.tasks, true, row.project.id)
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
                renderTaskList(projectRow.tasks, true, projectRow.project.id)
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
                  renderTaskList(groups[key], true, row.project.id)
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
          { key: 'missions', label: r.tabMissions },
        ],
        employeeTab,
        (key) => setEmployeeTab(key as 'overview' | 'projects' | 'missions'),
      )}

      {employeeTab === 'overview' && (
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
      )}

      {employeeTab === 'projects' && (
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

      {employeeTab === 'missions' && renderMissionsReport()}
    </>
  )

  const renderMissionsReport = () => {
    const statusFilterOptions: { key: 'All' | MissionStatus; label: string }[] = isManagement
      ? [
          { key: 'All', label: r.missionsFilterAll },
          { key: 'InProgress', label: t.missions.statusLabels.InProgress },
          { key: 'Scheduled', label: t.missions.statusLabels.Scheduled },
          { key: 'Completed', label: t.missions.statusLabels.Completed },
          { key: 'Cancelled', label: t.missions.statusLabels.Cancelled },
        ]
      : [
          { key: 'All', label: r.missionsFilterAll },
          { key: 'InProgress', label: t.missions.statusLabels.InProgress },
          { key: 'Scheduled', label: t.missions.statusLabels.Scheduled },
        ]

    return (
      <section className="users-panel">
          <div className="panel-header">
            <div>
              <h2>{r.missionsReportTitle}</h2>
              <p>{r.missionsReportSubtitle}</p>
            </div>
            <div className="project-detail-head-actions">
              <span className="missions-count-pill">{filteredMissions.length}</span>
              {isManagement && (
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={handlePrintActiveMissionsReport}
                >
                  🖨 {r.printMissionsBtn}
                </button>
              )}
              <button
                type="button"
                className="ghost-btn"
                onClick={() => onNavigate('missions')}
              >
                {r.openMissionsPageBtn}
              </button>
            </div>
          </div>

          <div className="reports-tabs reports-subtabs" role="tablist">
            {statusFilterOptions.map((option) => (
              <button
                key={option.key}
                type="button"
                role="tab"
                aria-selected={missionStatusFilter === option.key}
                className={`reports-tab ${missionStatusFilter === option.key ? 'active' : ''}`}
                onClick={() => setMissionStatusFilter(option.key)}
              >
                {option.label}
              </button>
            ))}
          </div>

          {missions.length === 0 ? (
            <div className="reports-empty reports-empty-compact">
              <p>{r.noMissionsReport}</p>
            </div>
          ) : filteredMissions.length === 0 ? (
            <div className="reports-empty reports-empty-compact">
              <p>{r.noMissionsFiltered}</p>
            </div>
          ) : (
            <div className="reports-project-list">
              {filteredMissions.map((mission) => {
                const progress = missionProgressPercent(mission)
                const doneTasks = mission.tasks.filter((task) => task.isCompleted).length
                return (
                  <button
                    type="button"
                    className="reports-compact-card reports-project-card"
                    key={mission.id}
                    onClick={() => setDetail({ kind: 'mission', id: mission.id })}
                  >
                    <div className="reports-project-top">
                      <div className="reports-project-identity">
                        <h3>{mission.title || mission.projectName || mission.location}</h3>
                        <p className="reports-project-meta">
                          {mission.employeeName}
                          {mission.employeeDepartment ? ` · ${mission.employeeDepartment}` : ''}
                          {mission.location ? ` · ${mission.location}` : ''}
                        </p>
                      </div>
                      <div
                        className="reports-project-ring"
                        style={{ '--ring-pct': `${progress}%` } as CSSProperties}
                        aria-label={`${Math.round(progress)}% ${r.completionRate}`}
                      >
                        <div className="reports-project-ring-inner">
                          <strong>{Math.round(progress)}%</strong>
                          <span>{r.completionRate}</span>
                        </div>
                      </div>
                    </div>

                    <div className="reports-project-badges">
                      <span
                        className={`mission-status-badge status-${mission.status.toLowerCase()}`}
                      >
                        {t.missions.statusLabels[mission.status]}
                      </span>
                      <span className="reports-count-badge">
                        {formatDateTime(mission.scheduledAt)}
                      </span>
                      {mission.projectName && (
                        <span className="reports-count-badge">{mission.projectName}</span>
                      )}
                      {mission.clientName && (
                        <span className="reports-count-badge">{mission.clientName}</span>
                      )}
                      <span className="reports-view-details">{r.viewDetails}</span>
                    </div>

                    <div className="reports-task-summary">
                      <span className="reports-task-pill current">
                        {r.missionTasksSummary}: {doneTasks}/{mission.tasks.length}
                      </span>
                      <span className="reports-task-pill pending">
                        {mission.notes.length} {r.missionNotesSummary}
                      </span>
                      <span className="reports-task-pill completed">
                        {mission.files.length} {r.missionFilesSummary}
                      </span>
                    </div>
                  </button>
                )
              })}
            </div>
          )}
        </section>
    )
  }

  const renderMissionDetailModal = (mission: Mission) => {
    const progress = missionProgressPercent(mission)
    return (
      <div className="modal-backdrop" role="dialog" aria-modal="true">
        <div className="modal-card reports-detail-modal">
          <div className="reports-detail-head">
            <div>
              <p className="welcome-eyebrow">{t.missions.missionDetails}</p>
              <h3>{mission.title || mission.projectName || mission.location}</h3>
              <p className="reports-project-meta">
                {mission.employeeName}
                {mission.employeeDepartment ? ` · ${mission.employeeDepartment}` : ''}
              </p>
            </div>
            <div className="project-detail-head-actions">
              <span className={`mission-status-badge status-${mission.status.toLowerCase()}`}>
                {t.missions.statusLabels[mission.status]}
              </span>
              <button
                type="button"
                className="ghost-btn"
                onClick={() => {
                  setDetail(null)
                  onNavigate('missions')
                }}
              >
                {r.openMissionsPageBtn}
              </button>
              <button type="button" className="ghost-btn" onClick={() => setDetail(null)}>
                {r.closeDetails}
              </button>
            </div>
          </div>

          <div className="reports-detail-meta">
            <div className="project-meta-item">
              <span>{t.missions.labelLocation}</span>
              <strong>{mission.location || '—'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{t.missions.labelTime}</span>
              <strong>{formatDateTime(mission.scheduledAt)}</strong>
            </div>
            <div className="project-meta-item">
              <span>{t.missions.labelProject}</span>
              <strong>{mission.projectName || '—'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{t.missions.labelClient}</span>
              <strong>{mission.clientName || '—'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{t.missions.labelContact}</span>
              <strong>{mission.clientContact || '—'}</strong>
            </div>
            <div className="project-meta-item">
              <span>{r.completionRate}</span>
              <strong>{Math.round(progress)}%</strong>
            </div>
          </div>

          {renderProgress(progress)}

          {mission.brief && (
            <>
              <h4 className="reports-detail-subtitle">{t.missions.labelBrief}</h4>
              <p className="reports-project-meta" style={{ whiteSpace: 'pre-wrap' }}>
                {mission.brief}
              </p>
            </>
          )}

          <h4 className="reports-detail-subtitle">{t.missions.missionTasksTitle}</h4>
          {mission.tasks.length === 0 ? (
            <p className="reports-no-tasks">{t.missions.noMissionTasks}</p>
          ) : (
            <ul className="reports-task-list">
              {mission.tasks.map((task) => (
                <li
                  className={`reports-task-item ${task.isCompleted ? 'done' : 'inprogress'}`}
                  key={task.id}
                >
                  <div className="reports-task-main">
                    <strong>{task.title}</strong>
                    <small>{task.addedByName}</small>
                  </div>
                  <div className="reports-task-right">
                    <span
                      className={`reports-status-chip ${task.isCompleted ? 'done' : 'todo'}`}
                    >
                      {task.isCompleted ? r.statusCompleted : r.statusPending}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <h4 className="reports-detail-subtitle">{t.missions.missionLogNotesTitle}</h4>
          {mission.notes.length === 0 ? (
            <p className="reports-no-tasks">{t.missions.noMissionNotes}</p>
          ) : (
            <ul className="reports-task-list">
              {mission.notes.map((note) => (
                <li className="reports-task-item" key={note.id}>
                  <div className="reports-task-main">
                    <strong>{note.authorName}</strong>
                    <small>{note.content}</small>
                  </div>
                  <div className="reports-task-right">
                    <small>{formatDateTime(note.createdAtUtc)}</small>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    )
  }

  const renderDailyReportLog = () => (
    <section className="users-panel reports-daily-log-panel">
      <div className="panel-header">
        <div>
          <h2>{r.dailyReportsTitle}</h2>
          <p>{r.dailyReportsSubtitle}</p>
        </div>
        <div className="project-detail-head-actions">
          <span className="missions-count-pill">
            {dailyReportGroups.reduce((total, group) => total + group.entries.length, 0)}
          </span>
          {isManagement && (
            <button
              type="button"
              className="ghost-btn"
              onClick={handlePrintDailyByEmployeeReport}
            >
              🖨 {r.printDailyBtn}
            </button>
          )}
        </div>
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
                {group.entries.map((entry) => {
                  const isComplete = entry.report.completionPercent >= 100
                  return (
                    <li className="reports-daily-item-wrap" key={entry.report.id}>
                      <button
                        type="button"
                        className="reports-daily-item clickable"
                        onClick={() =>
                          openDailyReportDetail(entry.project.id, entry.task.id, entry.report.id)
                        }
                      >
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
                            {isComplete && (
                              <span
                                className={`report-approval-badge ${
                                  entry.report.isApproved ? 'approved' : 'pending'
                                }`}
                              >
                                {entry.report.isApproved
                                  ? `✓ ${r.reportApprovalApproved}`
                                  : `⏳ ${r.reportApprovalPending}`}
                              </span>
                            )}
                          </div>
                          <p>{entry.report.summary}</p>
                        </div>
                        <div className="reports-daily-progress">
                          <span>{Math.round(clampPercent(entry.report.completionPercent))}%</span>
                          <small>{r.reportProgressLabel}</small>
                          <span className="reports-task-open-hint">{r.openReportAction}</span>
                        </div>
                      </button>
                    </li>
                  )
                })}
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
          { key: 'missions', label: r.tabMissions },
        ],
        managementTab,
        (key) => setManagementTab(key as ReportTab),
      )}

      {managementTab === 'overview' && (
        <>
          {renderKpiGrid([
            { label: r.kpiProjects, value: managementKpis.projects },
            {
              label: r.kpiInProgressMissions,
              value: missions.filter(
                (m) => m.status === 'InProgress' || m.status === 'Scheduled',
              ).length,
              modifier: 'current',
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
          <section className="users-panel reports-print-panel">
            <div className="panel-header">
              <div>
                <h2>{r.printSectionTitle}</h2>
                <p>{r.printSectionSubtitle}</p>
              </div>
            </div>
            <div className="reports-print-actions">
              <button type="button" className="ghost-btn" onClick={handlePrintProjectsReport}>
                🖨 {r.printProjectsBtn}
              </button>
              <button type="button" className="ghost-btn" onClick={handlePrintEmployeesReport}>
                🖨 {r.printEmployeesBtn}
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={handlePrintDailyByEmployeeReport}
              >
                🖨 {r.printDailyBtn}
              </button>
              <button
                type="button"
                className="ghost-btn"
                onClick={handlePrintActiveMissionsReport}
              >
                🖨 {r.printMissionsBtn}
              </button>
            </div>
          </section>
        </>
      )}

      {managementTab === 'projects' && (
        <section className="users-panel">
          <div className="panel-header">
            <div>
              <h2>{r.tabProjects}</h2>
            </div>
            <div className="project-detail-head-actions">
              <span className="missions-count-pill">{managementKpis.projects}</span>
              <button type="button" className="ghost-btn" onClick={handlePrintProjectsReport}>
                🖨 {r.printProjectsBtn}
              </button>
            </div>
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
            <div className="project-detail-head-actions">
              <span className="missions-count-pill">{managementKpis.employees}</span>
              <button type="button" className="ghost-btn" onClick={handlePrintEmployeesReport}>
                🖨 {r.printEmployeesBtn}
              </button>
            </div>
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

      {managementTab === 'missions' && renderMissionsReport()}
    </>
  )

  return (
    <div className="dash-shell home-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        activeRoute="reports"
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main home-main">
        <section className="home-hero reports-hero">
          <div className="reports-heading">
            {isEmployee && <p className="welcome-eyebrow">{r.employeeBadge}</p>}
            <h1>{isEmployee ? r.employeeTitle : r.title}</h1>
            {isEmployee && <p className="home-hero-subtitle">{r.employeeSubtitle}</p>}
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
      {selectedMission && renderMissionDetailModal(selectedMission)}
      {selectedTaskContext && (() => {
        const { project, task } = selectedTaskContext
        const assignees = getTaskAssignees(task)
        const comments = task.comments ?? []
        const reports = task.dailyReports ?? []
        return (
          <div className="modal-backdrop reports-task-modal-backdrop" role="dialog" aria-modal="true">
            <div className="modal-card reports-detail-modal reports-task-detail-modal">
              <div className="reports-detail-head">
                <div>
                  <p className="welcome-eyebrow">{r.taskDetailsTitle}</p>
                  <h3>{task.title}</h3>
                  <p className="reports-project-meta">{project.name}</p>
                </div>
                <div className="project-detail-head-actions">
                  <span className={`reports-status-chip ${task.status.toLowerCase()}`}>
                    {taskStatusLabel(task.status)}
                  </span>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      setSelectedTaskRef(null)
                      setCommentError(null)
                      setCommentNotice(null)
                    }}
                  >
                    {r.backToProject}
                  </button>
                </div>
              </div>

              <div className="reports-detail-meta">
                <div className="project-meta-item">
                  <span>{d.projectStart}</span>
                  <strong>{formatDate(task.startDate)}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{d.projectDelivery}</span>
                  <strong>{formatDate(task.deliveryDate)}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.completionRate}</span>
                  <strong>{Math.round(clampPercent(task.completionPercent))}%</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.assignedEmployees}</span>
                  <strong>{assignees.length}</strong>
                </div>
              </div>

              {renderProgress(task.completionPercent)}

              {task.description && <p className="project-detail-desc">{task.description}</p>}

              <h4 className="reports-detail-subtitle">{r.assignedEmployees}</h4>
              <div className="reports-task-assignees modal-assignees">
                {assignees.length === 0 ? (
                  <span className="reports-task-assignee-chip empty">{r.unassignedTask}</span>
                ) : (
                  assignees.map((assignee) => (
                    <span
                      key={`${task.id}-modal-${assignee.id || assignee.fullName}`}
                      className="reports-task-assignee-chip"
                    >
                      👤 {assignee.fullName}
                      {assignee.department ? ` · ${assignee.department}` : ''}
                    </span>
                  ))
                )}
              </div>

              <section className="task-comments-section">
                <div className="task-comments-head">
                  <div>
                    <h4>{r.taskCommentsTitle}</h4>
                    <p>{r.taskCommentsSubtitle}</p>
                  </div>
                  <span className="reports-count-badge">
                    {comments.length} {r.taskCommentsCount}
                  </span>
                </div>

                {isManagement && (
                  <form
                    className="task-comment-form"
                    onSubmit={(event) => {
                      event.preventDefault()
                      void handleSubmitTaskComment(project, task)
                    }}
                  >
                    <div className="task-priority-row">
                      <span>{r.taskCommentPriorityLabel}</span>
                      <div className="task-priority-pills" role="group">
                        {(['Normal', 'High', 'Urgent'] as TaskCommentPriority[]).map((level) => (
                          <button
                            key={level}
                            type="button"
                            className={`task-priority-pill ${level.toLowerCase()} ${
                              commentPriority === level ? 'active' : ''
                            }`}
                            onClick={() => setCommentPriority(level)}
                          >
                            {priorityLabel(level)}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="task-comment-presets">
                      <button
                        type="button"
                        className="task-preset-chip"
                        onClick={() => {
                          setCommentPriority('High')
                          setCommentText(r.taskCommentPresetSpeed)
                        }}
                      >
                        ⚡ {r.taskCommentPriorityHigh}
                      </button>
                      <button
                        type="button"
                        className="task-preset-chip urgent"
                        onClick={() => {
                          setCommentPriority('Urgent')
                          setCommentText(r.taskCommentPresetUrgent)
                        }}
                      >
                        🚨 {r.taskCommentPriorityUrgent}
                      </button>
                    </div>

                    <textarea
                      rows={3}
                      value={commentText}
                      placeholder={r.taskCommentPlaceholder}
                      onChange={(event) => setCommentText(event.target.value)}
                    />

                    {assignees.length > 0 ? (
                      <p className="task-comment-notify-info">
                        🔔 {r.taskCommentNotifyTarget}{' '}
                        <strong>{assignees.map((a) => a.fullName).join('، ')}</strong>
                      </p>
                    ) : (
                      <p className="task-comment-notify-info warning">
                        {r.taskCommentNoAssigneesWarning}
                      </p>
                    )}

                    {commentError && <div className="alert-error">{commentError}</div>}
                    {commentNotice && <div className="alert-success">{commentNotice}</div>}

                    <div className="task-comment-actions">
                      <button
                        type="submit"
                        className="primary-btn"
                        disabled={savingComment}
                      >
                        {savingComment ? r.taskCommentSending : r.taskCommentSubmit}
                      </button>
                    </div>
                  </form>
                )}

                {comments.length === 0 ? (
                  <p className="reports-no-tasks">{r.taskCommentsEmpty}</p>
                ) : (
                  <ul className="task-comment-list">
                    {comments.map((comment) => (
                      <li
                        key={comment.id}
                        className={`task-comment-item priority-${comment.priority.toLowerCase()}`}
                      >
                        <div className="task-comment-item-head">
                          <span
                            className={`task-comment-priority-badge ${comment.priority.toLowerCase()}`}
                          >
                            {priorityLabel(comment.priority)}
                          </span>
                          <strong>{comment.authorName}</strong>
                          <span className="task-comment-time">
                            {formatDateTime(comment.createdAtUtc)}
                          </span>
                        </div>
                        <p>{comment.content}</p>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <h4 className="reports-detail-subtitle">{d.dailyReportHistory}</h4>
              {approvalError && <div className="alert-error">{approvalError}</div>}
              {approvalNotice && <div className="alert-success">{approvalNotice}</div>}
              {reports.length === 0 ? (
                <p className="reports-no-tasks">{d.dailyReportEmpty}</p>
              ) : (
                <ul className="daily-report-list">
                  {reports.map((report) => {
                    const isComplete = report.completionPercent >= 100
                    return (
                      <li key={report.id}>
                        <div className="daily-report-row-head">
                          <strong>{formatDate(report.reportDate)}</strong>
                          <div className="daily-report-head-badges">
                            {isComplete && (
                              <span
                                className={`report-approval-badge ${
                                  report.isApproved ? 'approved' : 'pending'
                                }`}
                              >
                                {report.isApproved
                                  ? `✓ ${r.reportApprovalApproved}`
                                  : `⏳ ${r.reportApprovalPending}`}
                              </span>
                            )}
                            <span className="daily-report-percent">{report.completionPercent}%</span>
                          </div>
                        </div>
                        <span className="daily-report-user">{report.userName}</span>
                        <p>{report.summary}</p>
                        {isComplete && isManagement && !report.isApproved && (
                          <div className="daily-report-approve-row">
                            <button
                              type="button"
                              className="primary-btn report-approve-inline-btn"
                              disabled={approvingReportId === report.id}
                              onClick={() =>
                                void handleApproveReport(project.id, task.id, report.id)
                              }
                            >
                              {approvingReportId === report.id
                                ? r.reportApprovingBtn
                                : `✓ ${r.reportApproveBtn}`}
                            </button>
                          </div>
                        )}
                        {isComplete && report.isApproved && report.approvedByName && (
                          <small className="daily-report-approved-meta">
                            {r.reportApprovedByLabel} {report.approvedByName}
                            {report.approvedAtUtc
                              ? ` · ${formatDateTime(report.approvedAtUtc)}`
                              : ''}
                          </small>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          </div>
        )
      })()}
      {selectedDailyReportContext && (() => {
        const { project, task, report, employeeName, department } = selectedDailyReportContext
        const isComplete = report.completionPercent >= 100
        return (
          <div
            className="modal-backdrop reports-daily-modal-backdrop"
            role="dialog"
            aria-modal="true"
          >
            <div className="modal-card reports-detail-modal reports-daily-detail-modal">
              <div className="reports-detail-head">
                <div>
                  <p className="welcome-eyebrow">{r.reportDetailsTitle}</p>
                  <h3>{task.title}</h3>
                  <p className="reports-project-meta">{project.name}</p>
                </div>
                <div className="project-detail-head-actions">
                  <span className={`reports-status-chip ${task.status.toLowerCase()}`}>
                    {taskStatusLabel(task.status)}
                  </span>
                  <button
                    type="button"
                    className="ghost-btn"
                    onClick={() => {
                      setSelectedDailyReportRef(null)
                      setApprovalError(null)
                      setApprovalNotice(null)
                    }}
                  >
                    {r.closeDetails}
                  </button>
                </div>
              </div>

              <div className="reports-detail-meta">
                <div className="project-meta-item">
                  <span>{r.reportEmployeeLabel}</span>
                  <strong>{employeeName}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.reportDepartmentLabel}</span>
                  <strong>{department || '—'}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.reportDateLabel}</span>
                  <strong>{formatDate(report.reportDate)}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.reportSubmittedAtLabel}</span>
                  <strong>{formatDateTime(report.createdAtUtc)}</strong>
                </div>
                <div className="project-meta-item">
                  <span>{r.reportProgressLabel}</span>
                  <strong>{Math.round(clampPercent(report.completionPercent))}%</strong>
                </div>
              </div>

              {renderProgress(report.completionPercent)}

              <section className="report-summary-box">
                <h4>{r.reportSummaryLabel}</h4>
                <p>{report.summary}</p>
              </section>

              {isComplete && (
                <section
                  className={`report-approval-card ${
                    report.isApproved ? 'approved' : 'pending'
                  }`}
                >
                  <div className="report-approval-card-head">
                    <h4>{r.reportApprovalTitle}</h4>
                    <span
                      className={`report-approval-badge ${
                        report.isApproved ? 'approved' : 'pending'
                      }`}
                    >
                      {report.isApproved
                        ? `✓ ${r.reportApprovalApproved}`
                        : `⏳ ${r.reportApprovalPending}`}
                    </span>
                  </div>

                  {report.isApproved ? (
                    <div className="report-approval-done">
                      <p>{r.reportApprovalDoneText}</p>
                      <small>
                        {r.reportApprovedByLabel} <strong>{report.approvedByName || '—'}</strong>
                        {report.approvedAtUtc
                          ? ` · ${formatDateTime(report.approvedAtUtc)}`
                          : ''}
                      </small>
                    </div>
                  ) : (
                    <>
                      <p>{r.reportApprovalHint}</p>
                      {approvalError && <div className="alert-error">{approvalError}</div>}
                      {isManagement && (
                        <div className="report-approval-actions">
                          <button
                            type="button"
                            className="primary-btn"
                            disabled={approvingReportId === report.id}
                            onClick={() =>
                              void handleApproveReport(project.id, task.id, report.id)
                            }
                          >
                            {approvingReportId === report.id
                              ? r.reportApprovingBtn
                              : `✓ ${r.reportApproveBtn}`}
                          </button>
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}

              {approvalNotice && <div className="alert-success">{approvalNotice}</div>}

              <div className="report-detail-footer">
                <button
                  type="button"
                  className="ghost-btn"
                  onClick={() => {
                    setSelectedDailyReportRef(null)
                    openTaskDetail(project.id, task.id)
                  }}
                >
                  {r.openTaskFromReportBtn}
                </button>
              </div>
            </div>
          </div>
        )
      })()}
    </div>
  )
}
