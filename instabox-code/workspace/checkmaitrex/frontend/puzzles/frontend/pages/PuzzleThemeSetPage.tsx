import { Link, useParams } from 'react-router-dom'
import { ChevronLeft, Puzzle } from 'lucide-react'
import {
  getPuzzleTheme,
  getPuzzleThemeCategory,
} from '../data/themes'
import '../styles/PuzzleThemes.css'

export default function PuzzleThemeSetPage() {
  const { categorySlug, themeSlug, setId } = useParams()

  const category = getPuzzleThemeCategory(categorySlug)
  const theme = getPuzzleTheme(categorySlug, themeSlug)
  const puzzleSet = theme?.sets.find((set) => set.id === setId)

  if (!category || !theme || !puzzleSet) {
    return (
      <main className="puzzle-themes-page">
        <div className="puzzle-themes-empty">
          <h2>Puzzle Set Not Found</h2>
          <p>
            This puzzle set does not exist or has not been added yet.
          </p>
          <Link
            to="/puzzles/themes"
            className="puzzle-themes-action"
          >
            Back to Puzzle Themes
          </Link>
        </div>
      </main>
    )
  }

  return (
    <main className="puzzle-themes-page">
      <header className="puzzle-themes-header">
        <Link
          to={`/puzzles/themes/${category.slug}/${theme.slug}`}
          className="puzzle-themes-back"
        >
          <ChevronLeft size={18} />
          <span>{theme.name}</span>
        </Link>

        <div className="puzzle-themes-heading">
          <span className="puzzle-themes-eyebrow">
            {category.name.toUpperCase()} / {theme.name.toUpperCase()}
          </span>
          <h1>{puzzleSet.title}</h1>
          <p>{puzzleSet.description}</p>
        </div>
      </header>

      <section className="puzzle-themes-content">
        <div className="puzzle-theme-set-overview">
          <div className="puzzle-theme-overview-icon">
            <Puzzle size={25} />
          </div>

          <div className="puzzle-theme-overview-info">
            <span>PUZZLE SET</span>
            <h2>{puzzleSet.title}</h2>
            <p>{theme.name}</p>
          </div>

          <div className="puzzle-theme-overview-count">
            <strong>{puzzleSet.puzzleCount}</strong>
            <span>PUZZLES</span>
          </div>
        </div>

        <div className="puzzle-themes-empty">
          <Puzzle size={30} />
          <h3>Puzzles Not Available Yet</h3>
          <p>
            This set is prepared for future puzzle content. The
            interactive chessboard and puzzle-solving experience
            will be connected once the actual puzzle data and
            gameplay system are available.
          </p>

          <Link
            to={`/puzzles/themes/${category.slug}/${theme.slug}`}
            className="puzzle-themes-action"
          >
            Back to {theme.name}
          </Link>
        </div>
      </section>
    </main>
  )
}
