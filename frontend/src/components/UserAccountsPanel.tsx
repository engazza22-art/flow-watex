import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { translations, translateError } from '../i18n/translations'
import {
  ApiError,
  createUserApi,
  fetchUsersApi,
  resetUserPasswordApi,
  updateUserStatusApi,
} from '../services/api'
import type { JobTitle, Language, UserProfile, UserRole } from '../types/auth'

const JOB_TITLE_OPTIONS: JobTitle[] = ['Engineer', 'Technician', 'Worker', 'Assistant']

interface UserAccountsPanelProps {
  lang: Language
  token: string
  currentUserId: string
  onSignOut: () => void
}

export function UserAccountsPanel({
  lang,
  token,
  currentUserId,
  onSignOut,
}: UserAccountsPanelProps) {
  const t = translations[lang]
  const d = t.dashboard

  const [users, setUsers] = useState<UserProfile[]>([])
  const [loadingUsers, setLoadingUsers] = useState(true)
  const [usersError, setUsersError] = useState<string | null>(null)
  const [actionFeedback, setActionFeedback] = useState<string | null>(null)

  const [searchQuery, setSearchQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState<'All' | UserRole>('All')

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

  const loadUsers = useCallback(async () => {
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
  }, [lang, onSignOut, t.errors.UNKNOWN, token])

  useEffect(() => {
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
  }, [lang, onSignOut, t.errors.UNKNOWN, token])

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

  const handleToggleStatus = async (target: UserProfile) => {
    if (target.id === currentUserId) return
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

  const jobTitleLabel = (jobTitle: JobTitle | '') => {
    if (!jobTitle) return '-'
    return t.jobTitles[jobTitle]
  }

  const formatDate = (iso: string | null) => {
    if (!iso) return d.firstLogin
    return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
    })
  }

  return (
    <>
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
                  const isSelf = item.id === currentUserId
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
    </>
  )
}
