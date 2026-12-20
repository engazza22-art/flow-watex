import { translations } from '../i18n/translations'
import type { AppRoute, Language, UserProfile } from '../types/auth'
import { NotificationsButton } from './NotificationsButton'

interface AppTopbarProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  activeRoute?: AppRoute
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

export function AppTopbar({
  lang,
  token,
  user,
  activeRoute,
  onToggleLang,
  onNavigate,
  onSignOut,
}: AppTopbarProps) {
  const t = translations[lang]
  const isManagement = user?.role === 'Management'

  return (
    <header className="dash-topbar">
      <div className="brand-mark">
        <span className="brand-dot" aria-hidden="true" />
        <span className="brand-name">
          {t.brandName} <span className="brand-watex">{t.brandSubName}</span>
        </span>
        {user && (
          <>
            <span className="brand-sep" aria-hidden="true">·</span>
            <div className="user-chip">
              <span className="user-chip-name">{user.fullName}</span>
              <span className="user-chip-sub" dir="ltr">
                @{user.username}
              </span>
            </div>
            <span className={`role-badge ${user.role.toLowerCase()}`}>
              {t.roles[user.role]}
            </span>
          </>
        )}
      </div>

      <div className="topbar-actions">
        <NotificationsButton lang={lang} token={token} user={user} onNavigate={onNavigate} />

        <nav className="topbar-nav" aria-label="Main navigation">
          {activeRoute !== 'home' && (
            <button type="button" className="topbar-nav-link" onClick={() => onNavigate('home')}>
              <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 10.5 12 3l9 7.5" />
                <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
              </svg>
              <span>{t.navHome}</span>
            </button>
          )}

          {isManagement && activeRoute !== 'dashboard' && (
            <button type="button" className="topbar-nav-link" onClick={() => onNavigate('dashboard')}>
              <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="3" y="3" width="7" height="7" rx="1.5" />
                <rect x="14" y="3" width="7" height="7" rx="1.5" />
                <rect x="3" y="14" width="7" height="7" rx="1.5" />
                <rect x="14" y="14" width="7" height="7" rx="1.5" />
              </svg>
              <span>{t.navDashboard}</span>
            </button>
          )}

          {activeRoute !== 'missions' && (
            <button type="button" className="topbar-nav-link" onClick={() => onNavigate('missions')}>
              <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 21s-6-5.3-6-10.5a6 6 0 1 1 12 0C18 15.7 12 21 12 21Z" />
                <circle cx="12" cy="10.5" r="2.2" />
              </svg>
              <span>{t.navMissions}</span>
            </button>
          )}

          {isManagement && activeRoute !== 'employees' && (
            <button type="button" className="topbar-nav-link" onClick={() => onNavigate('employees')}>
              <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                <circle cx="9" cy="7" r="4" />
                <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
                <path d="M16 3.13a4 4 0 0 1 0 7.75" />
              </svg>
              <span>{t.navEmployees}</span>
            </button>
          )}

          {activeRoute !== 'reports' && (
            <button type="button" className="topbar-nav-link" onClick={() => onNavigate('reports')}>
              <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M3 3v18h18" />
                <path d="M7 15v-4" />
                <path d="M12 15V7" />
                <path d="M17 15v-2" />
              </svg>
              <span>{t.navReports}</span>
            </button>
          )}
        </nav>

        <button
          type="button"
          className="topbar-icon-btn"
          onClick={onToggleLang}
          title={t.switchLang}
          aria-label={t.switchLang}
        >
          <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9" />
            <path d="M3.6 9h16.8" />
            <path d="M3.6 15h16.8" />
            <path d="M12 3a14 14 0 0 1 0 18" />
            <path d="M12 3a14 14 0 0 0 0 18" />
          </svg>
        </button>

        {user ? (
          <button
            type="button"
            className="topbar-icon-btn danger-icon"
            onClick={onSignOut}
            title={t.home.signOut}
            aria-label={t.home.signOut}
          >
            <svg className="topbar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
              <polyline points="16 17 21 12 16 7" />
              <line x1="21" y1="12" x2="9" y2="12" />
            </svg>
          </button>
        ) : (
          <button type="button" className="primary-btn" onClick={() => onNavigate('dashboard')}>
            {t.home.signIn}
          </button>
        )}
      </div>
    </header>
  )
}
