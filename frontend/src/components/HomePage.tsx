import { AppTopbar } from './AppTopbar'
import { translations } from '../i18n/translations'
import type { AppRoute, Language, UserProfile } from '../types/auth'

interface HomePageProps {
  lang: Language
  token: string | null
  user: UserProfile | null
  onToggleLang: () => void
  onNavigate: (route: AppRoute) => void
  onSignOut: () => void
}

export function HomePage({ lang, token, user, onToggleLang, onNavigate, onSignOut }: HomePageProps) {
  const t = translations[lang]
  const h = t.home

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
        <section className="home-hero">
          <p className="welcome-eyebrow">{h.heroEyebrow}</p>
          <h1>{h.heroTitle}</h1>
          <p className="home-hero-subtitle">{h.heroSubtitle}</p>
        </section>

        <section className="users-panel home-links-panel">
          <div className="panel-header">
            <div>
              <h2>{h.quickLinksTitle}</h2>
              <p>{h.quickLinksSubtitle}</p>
            </div>
          </div>

          <div className="home-link-grid">
            <article className="home-link-card dashboard-link">
              <span className="home-link-icon" aria-hidden="true">
                ◫
              </span>
              <h3>{h.dashboardTitle}</h3>
              <p>{h.dashboardDesc}</p>
              <button
                type="button"
                className="primary-btn home-link-btn"
                onClick={() => onNavigate('dashboard')}
              >
                {h.dashboardAction}
              </button>
            </article>

            <article className="home-link-card reports-link">
              <span className="home-link-icon" aria-hidden="true">
                ▤
              </span>
              <h3>{h.reportsTitle}</h3>
              <p>{h.reportsDesc}</p>
              <button
                type="button"
                className="ghost-btn home-link-btn"
                onClick={() => onNavigate('reports')}
              >
                {h.reportsAction}
              </button>
            </article>

            <article className="home-link-card missions-link">
              <span className="home-link-icon" aria-hidden="true">
                ➤
              </span>
              <h3>{h.missionsTitle}</h3>
              <p>{h.missionsDesc}</p>
              <button
                type="button"
                className="ghost-btn home-link-btn"
                onClick={() => onNavigate('missions')}
              >
                {h.missionsAction}
              </button>
            </article>
          </div>

          <p className="home-hint">{h.portalHint}</p>
        </section>
      </main>
    </div>
  )
}
