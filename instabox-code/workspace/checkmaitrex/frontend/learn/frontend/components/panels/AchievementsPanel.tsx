import { panelTitles } from '../../data/panelTitles'
import { PanelIntro } from '../PanelIntro'

type AchievementsPanelProps = {
  panel: 'achievements' | 'certificates'
}

export function AchievementsPanel({ panel }: AchievementsPanelProps) {
  const isCert = panel === 'certificates'

  return (
    <>
      <PanelIntro
        eyebrow="YOUR ACCOMPLISHMENTS"
        title={panelTitles[panel]}
        description={
          isCert
            ? 'Certificates earned after completing course requirements.'
            : 'Milestones that recognize your learning progress.'
        }
      />

      <div className="learn-achievement-grid">
        {(isCert
          ? [
              'Opening Fundamentals Certificate',
              'Tactical Thinking Certificate'
            ]
          : [
              'First Lesson',
              'Learning Explorer',
              'Daily Learner',
              'Course Finisher'
            ]
        ).map((item, index) => (
          <article key={item}>
            <span>
              {isCert ? '✦' : ['♟', '♞', '♜', '♛'][index]}
            </span>
            <strong>{item}</strong>
            <small>
              {isCert
                ? 'Locked · Sample'
                : index < 2
                  ? 'Sample achievement'
                  : 'Not yet unlocked'}
            </small>
          </article>
        ))}
      </div>
    </>
  )
}
