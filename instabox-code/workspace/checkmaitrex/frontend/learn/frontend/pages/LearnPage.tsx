
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  BookOpen,
  Bookmark,
  ChevronRight,
  Download,
  Flame,
  Library,
  Menu,
  Play,
  Settings
} from 'lucide-react'

import { courses } from '../data/courses'
import { categories } from '../data/categories'
import { levels } from '../data/levels'
import { learningTools } from '../data/learningTools'
import { dictionary } from '../data/dictionary'
import { panelTitles } from '../data/panelTitles'

import type { Course, LearnPanelKey } from '../types/learn'

import { CourseCard } from '../components/CourseCard'

import { LibraryPanel } from '../components/panels/LibraryPanel'
import { DashboardPanel } from '../components/panels/DashboardPanel'
import { NotesPanel } from '../components/panels/NotesPanel'
import { QuizPanel } from '../components/panels/QuizPanel'
import { DictionaryPanel } from '../components/panels/DictionaryPanel'
import { AskPanel } from '../components/panels/AskPanel'
import { OpeningExplorerPanel } from '../components/panels/OpeningExplorerPanel'
import { PracticePanel } from '../components/panels/PracticePanel'
import { DailyLessonPanel } from '../components/panels/DailyLessonPanel'
import { AchievementsPanel } from '../components/panels/AchievementsPanel'
import { MasterclassPanel } from '../components/panels/MasterclassPanel'
import { LearningPathPanel } from '../components/panels/LearningPathPanel'
import { PlaceholderPanel } from '../components/panels/PlaceholderPanel'
import { DownloadsPanel } from '../components/panels/DownloadsPanel'
import { WatchLaterPanel } from '../components/panels/WatchLaterPanel'

import '../styles/LearnPage.css'

const menuItems: { label: string; value: LearnPanelKey }[] = [
  { label: 'CCC-Lesson Library', value: 'library' },
  { label: 'Downloads', value: 'downloads' },
  { label: 'Watch Later', value: 'later' },
  { label: 'My Learning Dashboard', value: 'dashboard' },
  { label: 'CCC Chess Dictionary', value: 'dictionary' }
]

function LearnPage() {
  const navigate = useNavigate()

  const [activeCategory, setActiveCategory] = useState('All')
  const [activeLevel, setActiveLevel] = useState('All')
  const [panel, setPanel] = useState<LearnPanelKey | ''>('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [saved, setSaved] = useState<number[]>([2])

  const [notes, setNotes] = useState('')
  const [quizAnswer, setQuizAnswer] = useState('')
  const [quizChecked, setQuizChecked] = useState(false)
  const [question, setQuestion] = useState('')
  const [submitted, setSubmitted] = useState(false)
  const [dictionarySearch, setDictionarySearch] = useState('')

  const filteredCourses = useMemo(() => {
    return courses.filter(course => {
      const categoryMatch =
        activeCategory === 'All' || course.category === activeCategory

      const levelMatch =
        activeLevel === 'All' || course.level === activeLevel

      return categoryMatch && levelMatch
    })
  }, [activeCategory, activeLevel])

  const filteredDictionary = dictionary
    .filter(item =>
      `${item.term} ${item.definition}`
        .toLowerCase()
        .includes(dictionarySearch.toLowerCase())
    )
    .map(item => [item.term, item.definition])

  const openPanel = (value: LearnPanelKey) => {
    setPanel(value)
    setMenuOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  const toggleSaved = (id: number) => {
    setSaved(current =>
      current.includes(id)
        ? current.filter(item => item !== id)
        : [...current, id]
    )
  }

  const totalLessons = courses.reduce(
    (sum, course) => sum + course.lessons,
    0
  )

  const completedLessons = courses.reduce(
    (sum, course) => sum + course.completed,
    0
  )

  const progress = Math.round(
    (completedLessons / totalLessons) * 100
  )

  return (
    <main className="learn-page">
      <header className="learn-header">
        <button
          className="learn-icon-btn"
          onClick={() => panel ? setPanel('') : navigate('/')}
          aria-label="Back"
        >
          <ArrowLeft size={20} />
        </button>

        <div className="learn-header-title">
          <span>CHECKMAÎTRÉX CHESS CLUB</span>
          <h1>{panel ? panelTitles[panel] : 'Learn'}</h1>
        </div>

        <div className="learn-header-actions">
          <button
            className="learn-icon-btn"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Learning menu"
          >
            <Menu size={20} />
          </button>

          <button
            className="learn-icon-btn"
            onClick={() => openPanel('dashboard')}
            aria-label="Learning dashboard"
          >
            <Settings size={19} />
          </button>
        </div>
      </header>

      {menuOpen && (
        <div className="learn-menu">
          {menuItems.map(item => (
            <button
              key={item.value}
              onClick={() => openPanel(item.value)}
            >
              {item.label}
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      )}

      {panel ? (
        <section className="learn-panel">
          <button
            className="learn-back-link"
            onClick={() => setPanel('')}
          >
            <ArrowLeft size={16} />
            Back to Learn
          </button>

          <PanelContent
            panel={panel}
            notes={notes}
            setNotes={setNotes}
            quizAnswer={quizAnswer}
            setQuizAnswer={setQuizAnswer}
            quizChecked={quizChecked}
            setQuizChecked={setQuizChecked}
            question={question}
            setQuestion={setQuestion}
            submitted={submitted}
            setSubmitted={setSubmitted}
            dictionarySearch={dictionarySearch}
            setDictionarySearch={setDictionarySearch}
            filteredDictionary={filteredDictionary}
            filteredCourses={filteredCourses}
          />
        </section>
      ) : (
        <div className="learn-content">
          <section className="learn-welcome">
            <div>
              <span className="learn-eyebrow">
                YOUR CHESS JOURNEY STARTS HERE
              </span>

              <h2>
                Learn. Improve. <em>Master.</em>
              </h2>

              <p>
                Build your chess knowledge with structured lessons
                and guided training.
              </p>

              <button
                className="learn-primary-btn"
                onClick={() => openPanel('library')}
              >
                Explore Academy
                <ChevronRight size={16} />
              </button>
            </div>

            <div className="learn-hero-piece">♞</div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  START YOUR JOURNEY
                </span>
                <h2>Featured Course</h2>
              </div>

              <button
                className="learn-text-link"
                onClick={() => openPanel('library')}
              >
                View all
                <ChevronRight size={15} />
              </button>
            </div>

            <article className="learn-featured-course">
              <div className="learn-featured-art">
                <span>♟</span>
                <small>CCC ACADEMY · FEATURED</small>
              </div>

              <div className="learn-featured-info">
                <span className="learn-gold-label">
                  FEATURED MASTERCLASS
                </span>

                <h3>Master the Art of Chess</h3>

                <p>
                  Learn essential principles, understand positions,
                  and develop a stronger chess foundation.
                </p>

                <button
                  className="learn-primary-btn"
                  onClick={() => openPanel('masterclass')}
                >
                  <Play size={15} fill="currentColor" />
                  Start Learning
                </button>
              </div>
            </article>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  EXPLORE THE GAME
                </span>
                <h2>Learning Categories</h2>
              </div>

              <button
                className="learn-text-link"
                onClick={() => {
                  setActiveCategory('All')
                  openPanel('library')
                }}
              >
                View all
                <ChevronRight size={15} />
              </button>
            </div>

            <div className="learn-category-grid">
              {categories.map(category => (
                <button
                  className="learn-category-card"
                  key={category.name}
                  onClick={() => {
                    setActiveCategory(category.name)
                    openPanel('library')
                  }}
                >
                  <span>{category.icon}</span>
                  <strong>{category.name}</strong>
                  <small>{category.description}</small>
                </button>
              ))}
            </div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  CHOOSE YOUR CHALLENGE
                </span>
                <h2>Learning Levels</h2>
              </div>
            </div>

            <div className="learn-level-grid">
              {levels.map((level, index) => (
                <button
                  key={level}
                  className="learn-level-card"
                  onClick={() => {
                    setActiveLevel(level)
                    openPanel('library')
                  }}
                >
                  <span className="learn-level-number">
                    0{index + 1}
                  </span>

                  <strong>{level}</strong>

                  <small>
                    {[
                      'Build your foundation',
                      'Develop your skills',
                      'Refine your understanding',
                      'Advanced mastery'
                    ][index]}
                  </small>
                </button>
              ))}
            </div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  PICK UP WHERE YOU LEFT OFF
                </span>
                <h2>Continue Learning</h2>
              </div>

              <button
                className="learn-text-link"
                onClick={() => openPanel('library')}
              >
                View all
                <ChevronRight size={15} />
              </button>
            </div>

            <div className="learn-course-list">
              {courses
                .filter(course => course.completed > 0)
                .map(course => (
                  <CourseCard
                    key={course.id}
                    course={course}
                    saved={saved.includes(course.id)}
                    onSave={() => toggleSaved(course.id)}
                    onOpen={() => openPanel('masterclass')}
                  />
                ))}
            </div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  YOUR PERSONAL STUDY SPACE
                </span>
                <h2>My Learning</h2>
              </div>

              <button
                className="learn-text-link"
                onClick={() => openPanel('dashboard')}
              >
                Dashboard
                <ChevronRight size={15} />
              </button>
            </div>

            <div className="learn-dashboard-preview">
              <div className="learn-progress-ring">
                <strong>{progress}%</strong>
                <small>Progress</small>
              </div>

              <div className="learn-progress-details">
                <h3>Your learning progress</h3>

                <p>
                  {completedLessons} of {totalLessons} sample lessons completed
                </p>

                <div className="learn-progress-bar">
                  <span style={{ width: `${progress}%` }} />
                </div>

                <div className="learn-stats-row">
                  <span>
                    <BookOpen size={14} />
                    {completedLessons} Lessons
                  </span>

                  <span>
                    <Flame size={14} />
                    1 Day Streak
                  </span>
                </div>
              </div>
            </div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  LEARN SOMETHING NEW
                </span>
                <h2>Academy Features</h2>
              </div>
            </div>

            <div className="learn-tools-grid">
              {learningTools.map(tool => {
                const Icon = tool.icon

                return (
                  <button
                    className="learn-tool-card"
                    key={tool.panel}
                    onClick={() => openPanel(tool.panel)}
                  >
                    <span className="learn-tool-icon">
                      <Icon size={20} />
                    </span>

                    <span className="learn-tool-text">
                      <strong>{tool.title}</strong>
                      <small>{tool.subtitle}</small>
                    </span>

                    <ChevronRight size={16} />
                  </button>
                )
              })}
            </div>
          </section>

          <section className="learn-section">
            <div className="learn-section-heading">
              <div>
                <span className="learn-eyebrow">
                  YOUR STUDY COLLECTION
                </span>
                <h2>Your Library</h2>
              </div>
            </div>

            <div className="learn-library-grid">
              <button onClick={() => openPanel('library')}>
                <Library size={23} />
                <strong>CCC-Lesson Library</strong>
                <small>Browse all courses</small>
              </button>

              <button onClick={() => openPanel('downloads')}>
                <Download size={23} />
                <strong>Downloads</strong>
                <small>Saved learning materials</small>
              </button>

              <button onClick={() => openPanel('later')}>
                <Bookmark size={23} />
                <strong>Watch Later</strong>
                <small>Your saved lessons</small>
              </button>
            </div>
          </section>

          <footer className="learn-footer">
            <strong>CHECKMAÎTRÉX CHESS CLUB</strong>
            <span>Calculate. Conquer. Checkmate.</span>
          </footer>
        </div>
      )}
    </main>
  )
}

function PanelContent({
  panel,
  notes,
  setNotes,
  quizAnswer,
  setQuizAnswer,
  quizChecked,
  setQuizChecked,
  question,
  setQuestion,
  submitted,
  setSubmitted,
  dictionarySearch,
  setDictionarySearch,
  filteredDictionary,
  filteredCourses
}: {
  panel: LearnPanelKey
  notes: string
  setNotes: (value: string) => void
  quizAnswer: string
  setQuizAnswer: (value: string) => void
  quizChecked: boolean
  setQuizChecked: (value: boolean) => void
  question: string
  setQuestion: (value: string) => void
  submitted: boolean
  setSubmitted: (value: boolean) => void
  dictionarySearch: string
  setDictionarySearch: (value: string) => void
  filteredDictionary: string[][]
  filteredCourses: Course[]
}) {
  switch (panel) {
    case 'library':
      return (
        <LibraryPanel
          panel={panel}
          filteredCourses={filteredCourses}
        />
      )

    case 'downloads':
      return <DownloadsPanel />

    case 'later':
      return <WatchLaterPanel />

    case 'dashboard':
      return <DashboardPanel />

    case 'notes':
      return (
        <NotesPanel
          notes={notes}
          setNotes={setNotes}
        />
      )

    case 'quiz':
      return (
        <QuizPanel
          quizAnswer={quizAnswer}
          setQuizAnswer={setQuizAnswer}
          quizChecked={quizChecked}
          setQuizChecked={setQuizChecked}
        />
      )

    case 'dictionary':
      return (
        <DictionaryPanel
          dictionarySearch={dictionarySearch}
          setDictionarySearch={setDictionarySearch}
          filteredDictionary={filteredDictionary}
        />
      )

    case 'ask':
      return (
        <AskPanel
          question={question}
          setQuestion={setQuestion}
          submitted={submitted}
          setSubmitted={setSubmitted}
        />
      )

    case 'openings':
      return <OpeningExplorerPanel />

    case 'practice':
      return <PracticePanel />

    case 'daily':
      return <DailyLessonPanel />

    case 'achievements':
    case 'certificates':
      return <AchievementsPanel panel={panel} />

    case 'masterclass':
    case 'games':
      return <MasterclassPanel panel={panel} />

    case 'path':
      return <LearningPathPanel />

    default:
      return <PlaceholderPanel panel={panel} />
  }
}

export default LearnPage
