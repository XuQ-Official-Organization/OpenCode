import { Download } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'
import GlassButton from '../../../../shared/components/glass/GlassButton'
import { OPENINGS } from '../../../../shared/data/openings'
import { PLAYABLE_PUZZLES } from '../../../../shared/data/puzzles'
import { repository } from '../../../../shared/data/repository'

function downloadText(filename: string, text: string) {
  const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.click()
  URL.revokeObjectURL(url)
}

function openingsPgn(): string {
  return OPENINGS.map((opening) => {
    const pairs: string[] = []
    opening.moves.forEach((san, i) => {
      if (i % 2 === 0) pairs.push(`${i / 2 + 1}. ${san}`)
      else pairs.push(san)
    })
    return `[Event "${opening.name} (${opening.eco})"]\n[Site "CheckmaîtréX Opening Explorer"]\n\n${pairs.join(' ')} *\n`
  }).join('\n')
}

function puzzlesText(): string {
  return PLAYABLE_PUZZLES.map((puzzle) =>
    [
      `# ${puzzle.title} (${puzzle.theme}, ${puzzle.difficulty})`,
      `Goal: ${puzzle.goal}`,
      `FEN: ${puzzle.fen}`,
      `Solution: ${puzzle.solution.join(' ')}`,
      `Hint: ${puzzle.hint}`,
      '',
    ].join('\n'),
  ).join('\n')
}

export function DownloadsPanel() {
  const games = repository().games()

  return (
    <>
      <PanelIntro
        eyebrow="CCC ACADEMY"
        title="Downloads"
        description="Real files generated on this device from the app's own data — openings, puzzles, and your saved games."
      />

      <div className="learn-panel-card">
        <h3>Opening explorer pack (.pgn)</h3>
        <p>
          All {OPENINGS.length} built-in openings as a single PGN file you can
          load into any chess program.
        </p>
        <GlassButton onClick={() => downloadText('checkmaitrex-openings.pgn', openingsPgn())}>
          <Download size={15} /> Download openings.pgn
        </GlassButton>
      </div>

      <div className="learn-panel-card">
        <h3>Puzzle pack (.txt)</h3>
        <p>
          The {PLAYABLE_PUZZLES.length} playable CheckmaîtréX puzzles with FEN,
          goals, hints, and solutions.
        </p>
        <GlassButton onClick={() => downloadText('checkmaitrex-puzzles.txt', puzzlesText())}>
          <Download size={15} /> Download puzzles.txt
        </GlassButton>
      </div>

      <div className="learn-panel-card">
        <h3>My saved games (.pgn)</h3>
        {games.length > 0 ? (
          <>
            <p>{games.length} locally saved game(s) combined into one PGN file.</p>
            <GlassButton
              onClick={() =>
                downloadText(
                  'checkmaitrex-my-games.pgn',
                  games.map((g) => g.pgn).join('\n\n'),
                )
              }
            >
              <Download size={15} /> Download my games (.pgn)
            </GlassButton>
          </>
        ) : (
          <p>No saved games yet — finish a local or computer game and it will be exportable here.</p>
        )}
      </div>
    </>
  )
}

export default DownloadsPanel
