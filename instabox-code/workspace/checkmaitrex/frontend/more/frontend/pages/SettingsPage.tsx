
import { useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Accessibility,
  Bell,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  Info,
  LockKeyhole,
  Palette,
  Trash2,
  UserRound,
} from 'lucide-react'
import { Download, Upload } from 'lucide-react'
import GlassButton from '../../../shared/components/glass/GlassButton'
import { repository } from '../../../shared/data/repository'
import GlassToggle from '../../../shared/components/glass/GlassToggle'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
import '../styles/SettingsPage.css'

type ThemeChoice = 'dark' | 'light' | 'system'

function initialThemeChoice(): ThemeChoice {
  try {
    const saved = window.localStorage.getItem('cx-theme')
    if (saved === 'dark' || saved === 'light') return saved
  } catch {
    // Fall through to system preference.
  }
  return 'system'
}

function initialBoardTheme(): string {
  try {
    return window.localStorage.getItem('cx-board-theme') ?? 'classic'
  } catch {
    return 'classic'
  }
}

function initialReduceMotion(): boolean {
  try {
    return window.localStorage.getItem('cx-motion') === 'reduced'
  } catch {
    return false
  }
}

function SettingsPage() {
  const navigate = useNavigate()
  const [openSection, setOpenSection] = useState<string | null>('Appearance')
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(initialThemeChoice)
  const [boardTheme, setBoardTheme] = useState(initialBoardTheme)
  const [reduceMotion, setReduceMotion] = useState(initialReduceMotion)
  const [feedback, setFeedback] = useState('')
  const [glassQuality] = useState(
    () => document.documentElement.dataset.glassQuality ?? 'medium',
  )

  const applyTheme = (choice: ThemeChoice) => {
    setThemeChoice(choice)
    const resolved =
      choice === 'system'
        ? window.matchMedia('(prefers-color-scheme: light)').matches
          ? 'light'
          : 'dark'
        : choice
    document.documentElement.dataset.theme = resolved
    try {
      if (choice === 'system') {
        window.localStorage.removeItem('cx-theme')
      } else {
        window.localStorage.setItem('cx-theme', choice)
      }
    } catch {
      // Preference persistence is best-effort.
    }
    setFeedback(`Theme set to ${resolved}.`)
  }

  const applyBoardTheme = (value: string) => {
    setBoardTheme(value)
    try {
      window.localStorage.setItem('cx-board-theme', value)
    } catch {
      // Best-effort persistence.
    }
    setFeedback('Board theme saved — it applies to new games.')
  }

  const applyReduceMotion = (enabled: boolean) => {
    setReduceMotion(enabled)
    if (enabled) {
      document.documentElement.dataset.motion = 'reduced'
    } else {
      delete document.documentElement.dataset.motion
    }
    try {
      window.localStorage.setItem('cx-motion', enabled ? 'reduced' : 'full')
    } catch {
      // Best-effort persistence.
    }
    setFeedback(enabled ? 'Reduced motion on.' : 'Full motion on.')
  }

  const importInputRef = useRef<HTMLInputElement>(null)

  const exportData = () => {
    const blob = new Blob(
      [JSON.stringify(repository().exportAll(), null, 2)],
      { type: 'application/json' },
    )
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = 'checkmaitrex-data.json'
    anchor.click()
    URL.revokeObjectURL(url)
    setFeedback('Exported local games, progress, and preferences as JSON.')
  }

  const importData = async (file: File | undefined) => {
    if (!file) return
    try {
      const parsed = JSON.parse(await file.text()) as unknown
      const result = repository().importAll(parsed)
      setFeedback(
        `Imported ${result.games} game(s) and ${result.watchLater} Watch Later item(s). Reload pages to see them.`,
      )
    } catch (error) {
      setFeedback(
        `Import failed: ${error instanceof Error ? error.message : 'invalid file'}`,
      )
    }
  }

  const clearLocalData = () => {
    if (
      !window.confirm(
        'Delete locally saved games, puzzle progress, and Watch Later from this browser?',
      )
    ) {
      return
    }
    repository().clearUserData()
    setFeedback('Local games, progress, and Watch Later cleared.')
  }

  const toggleSection = (title: string) =>
    setOpenSection((current) => (current === title ? null : title))

  const sections = [
    {
      title: 'Account',
      description: 'Manage your profile and account information.',
      icon: UserRound,
      action: () => navigate('/settings/account'),
    },
    {
      title: 'Appearance',
      description: 'Customize the look and display of CheckmaîtréX.',
      icon: Palette,
      action: () => toggleSection('Appearance'),
    },
    {
      title: 'Gameplay',
      description: 'Open the chess board and start playing.',
      icon: Gamepad2,
      action: () => navigate('/play/local'),
    },
    {
      title: 'Notifications',
      description: 'Choose which updates and alerts you receive.',
      icon: Bell,
      action: () => navigate('/notifications'),
    },
    {
      title: 'Privacy & Safety',
      description: 'Manage locally stored games and progress.',
      icon: LockKeyhole,
      action: () => toggleSection('Privacy & Safety'),
    },
    {
      title: 'Accessibility',
      description: 'Adjust motion and display options.',
      icon: Accessibility,
      action: () => toggleSection('Accessibility'),
    },
    {
      title: 'About',
      description: 'View legal information about CheckmaîtréX App.',
      icon: Info,
      action: () => navigate('/legal'),
    },
  ]

  return (
    <main className="settings-page">
      <header className="settings-page-header">
        <button
          type="button"
          className="settings-back-button"
          onClick={() => navigate('/more')}
          aria-label="Back to More"
        >
          <ChevronLeft size={19} />
          <span>More</span>
        </button>

        <div className="settings-page-heading">
          <span className="settings-page-eyebrow">CHECKMAÎTRÉX APP</span>
          <h1>Settings</h1>
          <p>Manage your preferences and app experience.</p>
        </div>
      </header>

      <section className="settings-page-content">
        <div className="settings-section-intro">
          <h2>Preferences</h2>
          <p>Select a category to manage its settings.</p>
        </div>

        <div className="settings-categories">
          {sections.map((section) => {
            const Icon = section.icon

            return (
              <div key={section.title}>
                <button
                  type="button"
                  className="settings-category-card"
                  onClick={section.action}
                  aria-expanded={
                    ['Appearance', 'Privacy & Safety', 'Accessibility'].includes(
                      section.title,
                    )
                      ? openSection === section.title
                      : undefined
                  }
                >
                  <span className="settings-category-icon">
                    <Icon size={20} />
                  </span>

                  <span className="settings-category-copy">
                    <strong>{section.title}</strong>
                    <span>{section.description}</span>
                  </span>

                  <ChevronRight
                    className="settings-category-arrow"
                    size={18}
                  />
                </button>

                {section.title === 'Appearance' &&
                  openSection === 'Appearance' && (
                    <LiquidGlassSurface
                      preset="card"
                      className="cx-settings-appearance"
                      style={{ padding: 16, margin: '10px 0 14px' }}
                    >
                      <label style={{ display: 'grid', gap: 6 }}>
                        <span>Theme</span>
                        <select
                          className="glass-select"
                          value={themeChoice}
                          onChange={(e) => applyTheme(e.target.value as ThemeChoice)}
                        >
                          <option value="dark">Dark</option>
                          <option value="light">Light</option>
                          <option value="system">System preference</option>
                        </select>
                      </label>
                      <GlassButton onClick={() => navigate('/liquid-glass-lab')}>
                        Open the Liquid Glass lab
                      </GlassButton>
                      <label style={{ display: 'grid', gap: 6 }}>
                        <span>Chessboard theme</span>
                        <select
                          className="glass-select"
                          value={boardTheme}
                          onChange={(e) => applyBoardTheme(e.target.value)}
                        >
                          <option value="classic">Classic warm</option>
                          <option value="midnight">Midnight</option>
                          <option value="forest">Forest</option>
                        </select>
                      </label>
                      <p style={{ margin: 0, color: 'var(--cx-muted)', fontSize: 12 }}>
                        Glass quality on this device: <strong>{glassQuality}</strong>{' '}
                        (auto-detected from hardware, data-saver, and motion
                        preferences; refraction is enabled on high-end Chromium).
                      </p>
                    </LiquidGlassSurface>
                  )}

                {section.title === 'Accessibility' &&
                  openSection === 'Accessibility' && (
                    <div
                      className="glass-panel"
                      style={{ padding: 16, margin: '10px 0 14px' }}
                    >
                      <GlassToggle
                        checked={reduceMotion}
                        onChange={applyReduceMotion}
                        label="Reduce motion (disable decorative animation)"
                      />
                    </div>
                  )}

                {section.title === 'Privacy & Safety' &&
                  openSection === 'Privacy & Safety' && (
                    <div
                      className="glass-panel"
                      style={{ padding: 16, margin: '10px 0 14px', display: 'grid', gap: 10 }}
                    >
                      <p style={{ margin: 0, color: 'var(--cx-muted)', fontSize: 13 }}>
                        CheckmaîtréX stores games, puzzle progress, and
                        preferences only in this browser. There is no account
                        sync in this frontend build.
                      </p>
                      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                        <GlassButton onClick={exportData}>
                          <Download size={15} /> Export my data (JSON)
                        </GlassButton>
                        <GlassButton
                          onClick={() => importInputRef.current?.click()}
                        >
                          <Upload size={15} /> Import data file
                        </GlassButton>
                        <GlassButton variant="danger" onClick={clearLocalData}>
                          <Trash2 size={15} /> Clear local data
                        </GlassButton>
                      </div>
                      <input
                        ref={importInputRef}
                        type="file"
                        accept="application/json,.json"
                        hidden
                        aria-label="Import CheckmaîtréX data JSON"
                        onChange={(event) => {
                          void importData(event.target.files?.[0])
                          event.target.value = ''
                        }}
                      />
                    </div>
                  )}
              </div>
            )
          })}
        </div>

        {feedback && (
          <p className="glass-panel" style={{ padding: '10px 14px' }} role="status">
            {feedback}
          </p>
        )}
      </section>
    </main>
  )
}

export default SettingsPage
