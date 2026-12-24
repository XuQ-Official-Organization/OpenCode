
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'

const openings = [
  'Italian Game',
  'Ruy Lopez',
  'Sicilian Defense',
  'French Defense',
  'Queen’s Gambit'
]

export function OpeningExplorerPanel() {
  const [selectedOpening, setSelectedOpening] = useState('Italian Game')

  return (
    <>
      <PanelIntro
        eyebrow="OPENING STUDY"
        title="CCC Opening Explorer"
        description="Choose an opening to view a sample learning summary."
      />
      <div className="learn-opening-layout">
        <div className="learn-opening-board">
          {['♜', '♞', '♝', '♛', '♚', '♝', '♞', '♜', '♟', '♟', '♟', '♟', '♟', '♟', '♟', '♟'].map((piece, index) => (
            <span
              className={Math.floor(index / 4) % 2 === index % 2 ? 'light' : 'dark'}
              key={index}
            >
              {piece}
            </span>
          ))}
        </div>
        <div className="learn-opening-list">
          {openings.map(opening => (
            <button
              className={selectedOpening === opening ? 'active' : ''}
              key={opening}
              onClick={() => setSelectedOpening(opening)}
            >
              {opening}
              <ChevronRight size={15} />
            </button>
          ))}
        </div>
      </div>
      <div className="learn-panel-card">
        <h3>{selectedOpening}</h3>
        <p>
          Explore the opening’s ideas, common plans, key positions, and typical strategic themes.
        </p>
      </div>
    </>
  )
}
