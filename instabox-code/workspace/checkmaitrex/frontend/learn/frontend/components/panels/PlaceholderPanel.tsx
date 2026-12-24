
import { Sparkles } from 'lucide-react'
import GlassBadge from '../../../../shared/components/glass/GlassBadge'
import { panelTitles } from '../../data/panelTitles'
import { PanelIntro } from '../PanelIntro'
import type { LearnPanelKey } from '../../types/learn'

type PlaceholderPanelProps = {
  panel: LearnPanelKey
}

export function PlaceholderPanel({
  panel,
}: PlaceholderPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="CCC ACADEMY"
        title={panelTitles[panel] || 'Learn'}
        description="This section is part of the CCC Chess Academy frontend preview."
      />

      <div className="learn-panel-card">
        <GlassBadge tone="gold">PREVIEW — NOT YET IMPLEMENTED</GlassBadge>
        <Sparkles size={25} />
        <h3>Coming together in the Academy</h3>
        <p>
          This is a frontend sample. Real course content, progress tracking,
          downloads, and account features will be connected in a later
          development phase.
        </p>
      </div>
    </>
  )
}
