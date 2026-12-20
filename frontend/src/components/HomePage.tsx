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
    <div className="dash-shell home-shell home-page-shell">
      <AppTopbar
        lang={lang}
        token={token}
        user={user}
        activeRoute="home"
        onToggleLang={onToggleLang}
        onNavigate={onNavigate}
        onSignOut={onSignOut}
      />

      <main className="dash-main home-main">
        <section className="home-hero home-hero-electric">
          <div className="home-hero-content">
            <p className="welcome-eyebrow">{h.heroEyebrow}</p>
            <h1>{h.heroTitle}</h1>
            <p className="home-hero-subtitle">{h.heroSubtitle}</p>

            <nav className="home-stacked-links" aria-label={h.quickLinksTitle}>
              <button
                type="button"
                className="home-stacked-link"
                onClick={() => onNavigate('dashboard')}
              >
                <svg className="home-stacked-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <rect x="3" y="3" width="7" height="7" rx="1.5" />
                  <rect x="14" y="3" width="7" height="7" rx="1.5" />
                  <rect x="3" y="14" width="7" height="7" rx="1.5" />
                  <rect x="14" y="14" width="7" height="7" rx="1.5" />
                </svg>
                <span>{h.dashboardTitle}</span>
              </button>

              <button
                type="button"
                className="home-stacked-link"
                onClick={() => onNavigate('reports')}
              >
                <svg className="home-stacked-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M3 3v18h18" />
                  <path d="M7 15v-4" />
                  <path d="M12 15V7" />
                  <path d="M17 15v-2" />
                </svg>
                <span>{h.reportsTitle}</span>
              </button>

              <button
                type="button"
                className="home-stacked-link"
                onClick={() => onNavigate('missions')}
              >
                <svg className="home-stacked-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M12 21s-6-5.3-6-10.5a6 6 0 1 1 12 0C18 15.7 12 21 12 21Z" />
                  <circle cx="12" cy="10.5" r="2.2" />
                </svg>
                <span>{h.missionsTitle}</span>
              </button>
            </nav>

            <p className="home-hint">{h.portalHint}</p>
          </div>
        </section>
      </main>
    </div>
  )
}
