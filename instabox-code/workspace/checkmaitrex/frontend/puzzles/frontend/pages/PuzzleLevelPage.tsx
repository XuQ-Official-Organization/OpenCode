
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Lock, Trophy } from 'lucide-react'
import { puzzleAreas, puzzleRegions } from '../data'
import '../styles/PuzzleLevelPage.css'
import '../styles/PuzzleWorldThemes.css'

function PuzzleLevelPage() {
  const navigate = useNavigate()
  const { areaId, level } = useParams()

  const area = puzzleAreas.find((item) => item.id === areaId)

  const levelNumber = Math.max(
    1,
    Math.min(10, Number(level) || 1)
  )

  const levelName =
    area?.levels[levelNumber - 1] ?? 'Puzzle Level'

  const regionIndex = area
    ? puzzleRegions.findIndex(
        (region) => region.id === area.regionId
      ) + 1
    : 0

  const regionTheme = regionIndex > 0
    ? `region-theme-${String(regionIndex).padStart(2, '0')}`
    : ''

  if (!area) {
    return (
      <main className="cx-level-page">
        <button
          type="button"
          onClick={() => navigate('/puzzles')}
        >
          <ArrowLeft size={19} />
          Back to Puzzle Journey
        </button>

        <h2>Area not found</h2>
      </main>
    )
  }

  return (
    <main
      className={`cx-level-page ${area.theme} ${regionTheme}`}
    >
      <header className="cx-level-header">
        <button
          type="button"
          onClick={() =>
            navigate(`/puzzles?area=${area.id}`)
          }
          aria-label="Back to Puzzle Journey"
        >
          <ArrowLeft size={21} />
        </button>

        <div>
          <span>{area.name}</span>
          <h1>{levelName}</h1>
        </div>

        <div className="cx-level-header-number">
          LEVEL {levelNumber}
        </div>
      </header>

      <div className="cx-level-content">
        <section className="cx-level-intro">
          <span>YOUR LEVEL JOURNEY</span>

          <h2>{levelName}</h2>

          <p>
            Explore this level and complete its puzzle
            challenges to advance.
          </p>
        </section>

        <section className="cx-level-progress-card">
          <div className="cx-level-progress-top">
            <div>
              <span>LEVEL PROGRESS</span>
              <strong>Not started</strong>
            </div>

            <div>
              <span>LEVEL</span>
              <strong>
                {levelNumber} / 10
              </strong>
            </div>
          </div>

          <div className="cx-level-progress-track">
            <span style={{ width: '0%' }} />
          </div>

          <div className="cx-level-puzzle-dots">
            {Array.from({ length: 10 }, (_, index) => (
              <span key={index + 1}>
                {index + 1}
              </span>
            ))}
          </div>
        </section>

        <section className="cx-level-result">
          <div className="cx-level-result-icon">
            {levelNumber === 10 ? (
              <Trophy size={34} />
            ) : (
              <Lock size={30} />
            )}
          </div>

          <span>PUZZLE GAMEPLAY</span>

          <h2>{levelName}</h2>

          <p>
            The puzzle board, challenges, and gameplay
            controls are provided by the separate
            gameplay module.
          </p>
        </section>

        <button
          type="button"
          className="cx-level-reset-button"
          onClick={() => navigate('/puzzles')}
        >
          <ArrowLeft size={15} />
          Return to Puzzle Journey
        </button>
      </div>
    </main>
  )
}

export default PuzzleLevelPage
