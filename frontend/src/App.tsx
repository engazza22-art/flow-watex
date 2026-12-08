import { useCallback, useEffect, useState } from 'react'
import './App.css'

interface HealthResponse {
  status: string
  app: string
  framework: string
  timestampUtc: string
}

function App() {
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState<boolean>(true)

  const checkHealth = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('/api/health')
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data: HealthResponse = await res.json()
      setHealth(data)
    } catch (err) {
      setHealth(null)
      setError(err instanceof Error ? err.message : 'Backend unreachable')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    checkHealth()
  }, [checkHealth])

  return (
    <main className="flow-shell">
      <section className="flow-card">
        <div className="flow-badge">Flow Workspace</div>
        <h1>Flow</h1>
        <p className="flow-subtitle">
          React + TypeScript frontend connected to ASP.NET Core (.NET 10) Web API
        </p>

        <div className="flow-status-box">
          <div className="flow-status-row">
            <span>Backend API (`/api/health`)</span>
            {loading ? (
              <span className="pill pill-pending">Checking...</span>
            ) : health ? (
              <span className="pill pill-ok">Connected ({health.status})</span>
            ) : (
              <span className="pill pill-err">Offline ({error})</span>
            )}
          </div>
          {health && (
            <div className="flow-meta">
              <span>Framework: {health.framework}</span>
              <span>UTC: {new Date(health.timestampUtc).toLocaleString()}</span>
            </div>
          )}
        </div>

        <button type="button" className="flow-btn" onClick={checkHealth} disabled={loading}>
          {loading ? 'Checking...' : 'Check Backend Connection'}
        </button>
      </section>
    </main>
  )
}

export default App
