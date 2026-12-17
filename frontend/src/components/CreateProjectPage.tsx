import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { translations, translateError } from '../i18n/translations'
import { ApiError, createProjectApi, fetchUsersApi } from '../services/api'
import type { AppRoute, Language, ProjectStatus, UserProfile } from '../types/auth'

const PROJECT_STATUS_OPTIONS: ProjectStatus[] = ['New', 'InProgress', 'Completed', 'OnHold']

interface CreateProjectPageProps {
  lang: Language
  token: string
  user: UserProfile
  onToggleLang: () => void
  onSignOut: () => void
  onNavigate: (route: AppRoute) => void
}

type DraftProjectTask = {
  title: string
  description: string
  employeeIds: string[]
  startDate: string
  deliveryDate: string
}

const emptyDraftTask = (): DraftProjectTask => ({
  title: '',
  description: '',
  employeeIds: [],
  startDate: '',
  deliveryDate: '',
})

export function CreateProjectPage({
  lang,
  token,
  user,
  onToggleLang,
  onSignOut,
  onNavigate,
}: CreateProjectPageProps) {
  const t = translations[lang]
  const d = t.dashboard

  const [employeeOptions, setEmployeeOptions] = useState<UserProfile[]>([])
  const [loadingEmployees, setLoadingEmployees] = useState(true)

  const [name, setName] = useState('')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')
  const [status, setStatus] = useState<ProjectStatus>('New')
  const [startDate, setStartDate] = useState('')
  const [deliveryDate, setDeliveryDate] = useState('')
  const [selectedEmployeeIds, setSelectedEmployeeIds] = useState<string[]>([])
  const [draftTasks, setDraftTasks] = useState<DraftProjectTask[]>([emptyDraftTask()])
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadEmployees = useCallback(async () => {
    setLoadingEmployees(true)
    try {
      const list = await fetchUsersApi(token)
      setEmployeeOptions(list.filter((u) => u.role === 'Employee' && u.isActive))
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        onSignOut()
        return
      }
      // non-blocking; the form can still render
    } finally {
      setLoadingEmployees(false)
    }
  }, [onSignOut, token])

  useEffect(() => {
    void loadEmployees()
  }, [loadEmployees])

  const projectStatusLabel = (s: ProjectStatus) => {
    switch (s) {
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

  const toggleEmployeeSelection = (employeeId: string) => {
    setSelectedEmployeeIds((prev) => {
      const next = prev.includes(employeeId)
        ? prev.filter((id) => id !== employeeId)
        : [...prev, employeeId]
      setDraftTasks((tasks) =>
        tasks.map((task) => ({
          ...task,
          employeeIds: task.employeeIds.filter((id) => next.includes(id)),
        })),
      )
      return next
    })
  }

  const updateDraftTask = (index: number, patch: Partial<DraftProjectTask>) => {
    setDraftTasks((prev) => prev.map((task, i) => (i === index ? { ...task, ...patch } : task)))
  }

  const toggleDraftTaskAssignee = (index: number, employeeId: string) => {
    setDraftTasks((prev) =>
      prev.map((task, i) =>
        i !== index
          ? task
          : {
              ...task,
              employeeIds: task.employeeIds.includes(employeeId)
                ? task.employeeIds.filter((id) => id !== employeeId)
                : [...task.employeeIds, employeeId],
            },
      ),
    )
  }

  const addDraftTask = () => setDraftTasks((prev) => [...prev, emptyDraftTask()])
  const removeDraftTask = (index: number) =>
    setDraftTasks((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)))

  const selectedEmployees = useMemo(
    () => employeeOptions.filter((e) => selectedEmployeeIds.includes(e.id)),
    [employeeOptions, selectedEmployeeIds],
  )

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError(null)

    if (startDate && deliveryDate && deliveryDate < startDate) {
      setError(t.errors.INVALID_DATE_RANGE)
      return
    }

    const preparedTasks = draftTasks
      .map((task) => ({
        title: task.title.trim(),
        description: task.description.trim(),
        employeeIds: task.employeeIds.filter((id) => selectedEmployeeIds.includes(id)),
        startDate: task.startDate || null,
        deliveryDate: task.deliveryDate || null,
      }))
      .filter((task) => task.title.length > 0)

    for (const task of preparedTasks) {
      if (task.startDate && task.deliveryDate && task.deliveryDate < task.startDate) {
        setError(t.errors.INVALID_DATE_RANGE)
        return
      }
    }

    setSaving(true)
    try {
      await createProjectApi(token, {
        name: name.trim(),
        location: location.trim(),
        description: description.trim(),
        status,
        startDate: startDate || null,
        deliveryDate: deliveryDate || null,
        employeeIds: selectedEmployeeIds,
        tasks: preparedTasks,
      })
      onNavigate('dashboard')
    } catch (err) {
      setError(
        err instanceof ApiError
          ? translateError(lang, err.code, err.accountRole, err.message)
          : t.errors.UNKNOWN,
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="dash-shell">
      <header className="dash-topbar">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">{t.brandName}</span>
          <span className="role-badge management">{t.roles.Management}</span>
        </div>
        <div className="topbar-actions">
          <div className="user-chip">
            <span className="user-chip-name">{user.fullName}</span>
            <span className="user-chip-sub" dir="ltr">@{user.username}</span>
          </div>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('home')}>
            {t.navHome}
          </button>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('dashboard')}>
            {t.navDashboard}
          </button>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('employees')}>
            {t.navEmployees}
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
        <section className="page-header-row">
          <div>
            <p className="welcome-eyebrow">{d.projectsTitle}</p>
            <h1 className="page-title">{d.projectModalTitle}</h1>
            <p className="page-subtitle">{d.projectsSubtitle}</p>
          </div>
          <button type="button" className="ghost-btn" onClick={() => onNavigate('dashboard')}>
            {d.modalCancel}
          </button>
        </section>

        <section className="users-panel create-project-panel">
          {error && <div className="alert-error">{error}</div>}
          <form className="modal-form create-project-form" onSubmit={handleSubmit}>
            <div className="form-section">
              <h3 className="form-section-title">{d.projectModalTitle}</h3>
              <div className="field-group">
                <label htmlFor="project-name">{d.projectName}</label>
                <input
                  id="project-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={d.projectNamePh}
                  required
                  minLength={2}
                  maxLength={120}
                />
              </div>

              <div className="field-group">
                <label htmlFor="project-location">{d.projectLocation}</label>
                <input
                  id="project-location"
                  type="text"
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  placeholder={d.projectLocationPh}
                  maxLength={200}
                />
              </div>

              <div className="field-group">
                <label htmlFor="project-description">{d.projectDescription}</label>
                <textarea
                  id="project-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={d.projectDescriptionPh}
                  maxLength={1500}
                />
              </div>

              <div className="modal-row-2">
                <div className="field-group">
                  <label htmlFor="project-status">{d.projectStatusLabel}</label>
                  <select
                    id="project-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ProjectStatus)}
                  >
                    {PROJECT_STATUS_OPTIONS.map((s) => (
                      <option key={s} value={s}>{projectStatusLabel(s)}</option>
                    ))}
                  </select>
                </div>
                <div />
              </div>

              <div className="modal-row-2">
                <div className="field-group">
                  <label htmlFor="project-start">{d.projectStartDate}</label>
                  <input id="project-start" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
                </div>
                <div className="field-group">
                  <label htmlFor="project-delivery">{d.projectDeliveryDate}</label>
                  <input id="project-delivery" type="date" value={deliveryDate} min={startDate || undefined} onChange={(e) => setDeliveryDate(e.target.value)} />
                </div>
              </div>
            </div>

            <div className="form-section">
              <h3 className="form-section-title">{d.projectEmployeesLabel}</h3>
              <p className="field-hint">{d.projectEmployeesHint}</p>
              {loadingEmployees ? (
                <div className="employee-picker-empty">...</div>
              ) : employeeOptions.length === 0 ? (
                <div className="employee-picker-empty">{d.projectEmployeesEmpty}</div>
              ) : (
                <div className="employee-picker employee-picker-wide">
                  {employeeOptions.map((employee) => (
                    <label key={employee.id} className="employee-option">
                      <input
                        type="checkbox"
                        checked={selectedEmployeeIds.includes(employee.id)}
                        onChange={() => toggleEmployeeSelection(employee.id)}
                      />
                      <span className="employee-option-info">
                        <span>{employee.fullName}</span>
                        <small>{employee.department}</small>
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            <div className="form-section project-init-tasks">
              <div className="project-init-tasks-head">
                <div>
                  <h3 className="form-section-title">{d.projectTasksInitTitle}</h3>
                  <p className="field-hint">{d.projectTasksInitHint}</p>
                </div>
                <button type="button" className="table-btn" onClick={addDraftTask}>
                  + {d.addTaskBtnInline}
                </button>
              </div>
              <div className="project-init-task-list">
                {draftTasks.map((task, index) => (
                  <div key={index} className="project-init-task-card">
                    <div className="project-init-task-card-head">
                      <strong>{d.taskLabel} #{index + 1}</strong>
                      {draftTasks.length > 1 && (
                        <button type="button" className="table-btn danger" onClick={() => removeDraftTask(index)}>
                          {d.removeTask}
                        </button>
                      )}
                    </div>
                    <div className="field-group">
                      <label>{d.taskTitle}</label>
                      <input
                        type="text"
                        value={task.title}
                        onChange={(e) => updateDraftTask(index, { title: e.target.value })}
                        placeholder={d.taskTitlePh}
                        maxLength={200}
                      />
                    </div>
                    <div className="field-group">
                      <label>{d.taskDescription}</label>
                      <textarea
                        rows={2}
                        value={task.description}
                        onChange={(e) => updateDraftTask(index, { description: e.target.value })}
                        placeholder={d.taskDescriptionPh}
                        maxLength={1000}
                      />
                    </div>
                    <div className="modal-row-2">
                      <div className="field-group">
                        <label>{d.taskStartDate}</label>
                        <input type="date" value={task.startDate} onChange={(e) => updateDraftTask(index, { startDate: e.target.value })} />
                      </div>
                      <div className="field-group">
                        <label>{d.taskDeliveryDate}</label>
                        <input type="date" value={task.deliveryDate} min={task.startDate || undefined} onChange={(e) => updateDraftTask(index, { deliveryDate: e.target.value })} />
                      </div>
                    </div>
                    <div className="field-group">
                      <label>{d.taskAssignees}</label>
                      <p className="field-hint">{d.taskAssigneesHint}</p>
                      {selectedEmployees.length === 0 ? (
                        <div className="employee-picker-empty">{d.projectEmployeesEmpty}</div>
                      ) : (
                        <div className="employee-picker">
                          {selectedEmployees.map((employee) => (
                            <label key={employee.id} className="employee-option">
                              <input
                                type="checkbox"
                                checked={task.employeeIds.includes(employee.id)}
                                onChange={() => toggleDraftTaskAssignee(index, employee.id)}
                              />
                              <span className="employee-option-info">
                                <span>{employee.fullName}</span>
                                <small>{employee.department}</small>
                              </span>
                            </label>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="form-actions-row">
              <button type="button" className="ghost-btn" onClick={() => onNavigate('dashboard')} disabled={saving}>
                {d.modalCancel}
              </button>
              <button type="submit" className="primary-btn" disabled={saving}>
                {saving ? d.projectSaving : d.projectSave}
              </button>
            </div>
          </form>
        </section>
      </main>
    </div>
  )
}
