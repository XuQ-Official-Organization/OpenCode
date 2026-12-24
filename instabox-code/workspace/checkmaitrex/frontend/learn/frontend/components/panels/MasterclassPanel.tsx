import {
  BookOpen,
  Lightbulb,
  Play,
  SearchCheck
} from 'lucide-react'
import { panelTitles } from '../../data/panelTitles'
import { FeatureRow } from '../FeatureRow'
import { PanelIntro } from '../PanelIntro'

type MasterclassPanelProps = {
  panel: 'masterclass' | 'games'
}

export function MasterclassPanel({ panel }: MasterclassPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="STUDY THE GAME"
        title={panelTitles[panel]}
        description="Learn through expert instruction and annotated chess examples."
      />

      <div className="learn-video-placeholder">
        <Play size={34} />
        <span>LESSON VIDEO PREVIEW</span>
      </div>

      <div className="learn-panel-card">
        <span className="learn-gold-label">
          CCC-TEAM · SAMPLE COURSE
        </span>
        <h3>
          {panel === 'games'
            ? 'A Classic Strategic Game'
            : 'Master the Art of Chess'}
        </h3>
        <p>
          Explore key moments, understand important decisions, and review
          the ideas behind each move.
        </p>
      </div>

      <div className="learn-feature-list">
        <FeatureRow
          icon={<BookOpen />}
          title="Introduction"
          detail="Understand the position and main ideas."
        />
        <FeatureRow
          icon={<SearchCheck />}
          title="Critical Moments"
          detail="Review the most important decisions."
        />
        <FeatureRow
          icon={<Lightbulb />}
          title="Key Takeaways"
          detail="Remember the strategic lessons."
        />
      </div>
    </>
  )
}
