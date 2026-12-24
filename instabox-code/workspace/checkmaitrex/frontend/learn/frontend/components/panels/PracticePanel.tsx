
import { Puzzle, Target, Crown } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'
import { FeatureRow } from '../FeatureRow'

export function PracticePanel() {
  return (
    <>
      <PanelIntro
        eyebrow="APPLY YOUR KNOWLEDGE"
        title="Practice After Learning"
        description="Reinforce lessons with related activities."
      />
      <div className="learn-feature-list">
        <FeatureRow
          icon={<Puzzle />}
          title="Opening Principles"
          detail="Practice piece development and center control."
        />
        <FeatureRow
          icon={<Target />}
          title="Tactical Patterns"
          detail="Train forks, pins, skewers, and discovered attacks."
        />
        <FeatureRow
          icon={<Crown />}
          title="Endgame Basics"
          detail="Review king activity and pawn promotion concepts."
        />
      </div>
    </>
  )
}
