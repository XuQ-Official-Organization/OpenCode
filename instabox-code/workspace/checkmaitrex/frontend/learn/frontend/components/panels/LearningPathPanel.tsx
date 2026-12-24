import { ChevronRight } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'

export function LearningPathPanel() {
  return (
    <>
      <PanelIntro
        eyebrow="YOUR PERSONAL CURRICULUM"
        title="Personalized Learning Path"
        description="A suggested sequence that builds knowledge step by step."
      />

      <div className="learn-path-list">
        {[
          'Opening Fundamentals',
          'Tactical Awareness',
          'Middlegame Planning',
          'Endgame Technique',
          'Master Game Study'
        ].map((item, index) => (
          <article key={item}>
            <span>{index + 1}</span>
            <div>
              <strong>{item}</strong>
              <small>
                {index === 0
                  ? 'Recommended starting point'
                  : 'Suggested next stage'}
              </small>
            </div>
            <ChevronRight size={17} />
          </article>
        ))}
      </div>
    </>
  )
}
