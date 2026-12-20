import { useEffect, useState, type FormEvent } from 'react'
import { translations, translateError } from '../i18n/translations'
import { ApiError, fetchHealthApi, loginApi } from '../services/api'
import type { Language, LoginResponse, UserRole } from '../types/auth'
import { unlockNotificationAudio } from '../utils/notificationSound'

interface LoginPageProps {
  lang: Language
  onToggleLang: () => void
  onLoginSuccess: (response: LoginResponse, remember: boolean) => void
}

interface DemoAccount {
  username: string
  password: string
  role: UserRole
  nameAr: string
  nameEn: string
  deptAr: string
  deptEn: string
}

const DEMO_ACCOUNTS: DemoAccount[] = [
  {
    username: 'admin',
    password: 'Admin@1234',
    role: 'Management',
    nameAr: 'سارة المنصور',
    nameEn: 'Sara Al-Mansour',
    deptAr: 'الإدارة العليا',
    deptEn: 'Executive Management',
  },
  {
    username: 'manager.ops',
    password: 'Manager@1234',
    role: 'Management',
    nameAr: 'خالد العتيبي',
    nameEn: 'Khaled Al-Otaibi',
    deptAr: 'إدارة العمليات',
    deptEn: 'Operations',
  },
  {
    username: 'ahmed.ali',
    password: 'Emp@1234',
    role: 'Employee',
    nameAr: 'أحمد علي',
    nameEn: 'Ahmed Ali',
    deptAr: 'المبيعات',
    deptEn: 'Sales',
  },
  {
    username: 'mona.hassan',
    password: 'Emp@1234',
    role: 'Employee',
    nameAr: 'منى حسن',
    nameEn: 'Mona Hassan',
    deptAr: 'خدمة العملاء',
    deptEn: 'Customer Care',
  },
]

export function LoginPage({ lang, onToggleLang, onLoginSuccess }: LoginPageProps) {
  const t = translations[lang]
  const [portal, setPortal] = useState<UserRole>('Employee')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [remember, setRemember] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [suggestedPortal, setSuggestedPortal] = useState<UserRole | null>(null)
  const [showDemo, setShowDemo] = useState(false)
  const [apiStatus, setApiStatus] = useState<'checking' | 'online' | 'offline'>('checking')

  useEffect(() => {
    let active = true
    fetchHealthApi()
      .then(() => {
        if (active) setApiStatus('online')
      })
      .catch(() => {
        if (active) setApiStatus('offline')
      })
    return () => {
      active = false
    }
  }, [])

  const handlePortalChange = (nextPortal: UserRole) => {
    setPortal(nextPortal)
    setErrorMsg(null)
    setSuggestedPortal(null)
  }

  const handleFillDemo = (account: DemoAccount) => {
    setPortal(account.role)
    setUsername(account.username)
    setPassword(account.password)
    setErrorMsg(null)
    setSuggestedPortal(null)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    // Unlock Web Audio synchronously inside the user's Sign In click so login alerts play reliably.
    unlockNotificationAudio()
    setErrorMsg(null)
    setSuggestedPortal(null)

    const trimmedUser = username.trim()
    if (!trimmedUser || !password) {
      setErrorMsg(t.validationRequired)
      return
    }

    setSubmitting(true)
    try {
      const response = await loginApi({
        username: trimmedUser,
        password,
        portal,
      })
      onLoginSuccess(response, remember)
    } catch (err) {
      if (err instanceof ApiError) {
        setErrorMsg(translateError(lang, err.code, err.accountRole, err.message))
        if (err.code === 'PORTAL_MISMATCH' && err.accountRole) {
          setSuggestedPortal(err.accountRole)
        }
      } else {
        setErrorMsg(t.errors.UNKNOWN)
      }
    } finally {
      setSubmitting(false)
    }
  }

  const isManagement = portal === 'Management'

  return (
    <div className="auth-shell">
      <div className="auth-topbar">
        <div className="brand-mark">
          <span className="brand-dot" aria-hidden="true" />
          <span className="brand-name">
            {t.brandName} <span className="brand-watex">{t.brandSubName}</span>
          </span>
          <span className="brand-sep">·</span>
          <span className="brand-sub">{t.brandTagline}</span>
        </div>

        <div className="topbar-actions">
          <span
            className={`status-pill ${
              apiStatus === 'online'
                ? 'status-ok'
                : apiStatus === 'offline'
                  ? 'status-err'
                  : 'status-pending'
            }`}
          >
            <span className="status-indicator" />
            {apiStatus === 'online'
              ? t.serverOnline
              : apiStatus === 'offline'
                ? t.serverOffline
                : t.serverChecking}
          </span>
          <button type="button" className="ghost-btn" onClick={onToggleLang}>
            {t.switchLang}
          </button>
        </div>
      </div>

      <main className="auth-main">
        <section className={`auth-card ${isManagement ? 'portal-management' : 'portal-employee'}`}>
          <header className="auth-header">
            <h1>{t.loginTitle}</h1>
            <p>{t.loginSubtitle}</p>
          </header>

          {/* Portal Switcher: Employees vs Management */}
          <div className="portal-tabs" role="tablist" aria-label={t.loginTitle}>
            <button
              type="button"
              role="tab"
              aria-selected={portal === 'Employee'}
              className={`portal-tab ${portal === 'Employee' ? 'active employee' : ''}`}
              onClick={() => handlePortalChange('Employee')}
            >
              <span className="portal-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                  <path d="M16 3.13a4 4 0 0 1 0 7.75" />
                </svg>
              </span>
              <span className="portal-copy">
                <strong>{t.employeePortal}</strong>
                <small>{t.employeePortalDesc}</small>
              </span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={portal === 'Management'}
              className={`portal-tab ${portal === 'Management' ? 'active management' : ''}`}
              onClick={() => handlePortalChange('Management')}
            >
              <span className="portal-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                  <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
                  <path d="m9 12 2 2 4-4" />
                </svg>
              </span>
              <span className="portal-copy">
                <strong>{t.managementPortal}</strong>
                <small>{t.managementPortalDesc}</small>
              </span>
            </button>
          </div>

          {errorMsg && (
            <div className="alert-error" role="alert">
              <div className="alert-text">{errorMsg}</div>
              {suggestedPortal && (
                <button
                  type="button"
                  className="alert-action"
                  onClick={() => handlePortalChange(suggestedPortal)}
                >
                  {suggestedPortal === 'Management'
                    ? t.switchToManagementPortal
                    : t.switchToEmployeePortal}
                </button>
              )}
            </div>
          )}

          <form className="auth-form" onSubmit={handleSubmit} noValidate>
            <div className="field-group">
              <label htmlFor="login-username">{t.usernameLabel}</label>
              <div className="input-wrap">
                <span className="input-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </span>
                <input
                  id="login-username"
                  type="text"
                  dir="ltr"
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={t.usernamePlaceholder}
                  disabled={submitting}
                  required
                />
              </div>
            </div>

            <div className="field-group">
              <label htmlFor="login-password">{t.passwordLabel}</label>
              <div className="input-wrap">
                <span className="input-icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
                    <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                  </svg>
                </span>
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  dir="ltr"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={t.passwordPlaceholder}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="toggle-vis-btn"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? t.hidePassword : t.showPassword}
                >
                  {showPassword ? t.hidePassword : t.showPassword}
                </button>
              </div>
            </div>

            <label className="remember-row">
              <input
                type="checkbox"
                checked={remember}
                onChange={(e) => setRemember(e.target.checked)}
              />
              <span>{t.rememberSession}</span>
            </label>

            <button
              type="submit"
              className={`submit-btn ${isManagement ? 'btn-management' : 'btn-employee'}`}
              disabled={submitting}
            >
              {submitting ? t.signingInBtn : t.signInBtn}
            </button>
          </form>

          <div className="demo-section">
            <button
              type="button"
              className="demo-toggle"
              onClick={() => setShowDemo((prev) => !prev)}
            >
              {showDemo ? t.demoAccountsHide : t.demoAccountsToggle}
            </button>

            {showDemo && (
              <div className="demo-panel">
                <p className="demo-note">{t.demoNote}</p>
                <div className="demo-list">
                  {DEMO_ACCOUNTS.map((acc) => (
                    <div key={acc.username} className="demo-item">
                      <div className="demo-info">
                        <div className="demo-head">
                          <strong>{lang === 'ar' ? acc.nameAr : acc.nameEn}</strong>
                          <span className={`role-badge ${acc.role.toLowerCase()}`}>
                            {t.roles[acc.role]}
                          </span>
                        </div>
                        <div className="demo-creds" dir="ltr">
                          <code>{acc.username}</code>
                          <span>/</span>
                          <code>{acc.password}</code>
                        </div>
                        <small>{lang === 'ar' ? acc.deptAr : acc.deptEn}</small>
                      </div>
                      <button
                        type="button"
                        className="demo-fill-btn"
                        onClick={() => handleFillDemo(acc)}
                      >
                        {t.demoUseBtn}
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </section>
      </main>
    </div>
  )
}
