import { translations } from '../i18n/translations'
import type { AppRoute, Language, UserProfile } from '../types/auth'
import { NotificationsButton } from './NotificationsButton'

interface AppTopbarProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

export function AppTopbar({
  lang,
  token,
  user,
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
        <span className="brand-name">{t.brandName}</span>
        {user && (
          <span className={`role-badge ${user.role.toLowerCase()}`}>
            {t.roles[user.role]}
          </span>
        )}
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

        <NotificationsButton lang={lang} token={token} user={user} onNavigate={onNavigate} />

        <button type="button" className="ghost-btn" onClick={() => onNavigate('home')}>
          {t.navHome}
        </button>
        <button type="button" className="ghost-btn" onClick={() => onNavigate('reports')}>
          {t.navReports}
        </button>
        <button type="button" className="ghost-btn" onClick={() => onNavigate('missions')}>
          {t.navMissions}
        </button>

        {isManagement && (
          <>
            <button type="button" className="ghost-btn" onClick={() => onNavigate('dashboard')}>
              {t.navDashboard}
            </button>
            <button type="button" className="ghost-btn" onClick={() => onNavigate('employees')}>
              {t.navEmployees}
            </button>
          </>
        )}

        <button type="button" className="ghost-btn" onClick={onToggleLang}>
          {t.switchLang}
        </button>

        {user ? (
          <button type="button" className="logout-btn" onClick={onSignOut}>
            {t.home.signOut}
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
