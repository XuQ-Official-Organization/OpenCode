import { useState } from 'react'
import { Check, Play } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'

export function DailyLessonPanel() {
  const [dailyDone, setDailyDone] = useState(false)

  return (
    <>
      <PanelIntro
        eyebrow="DAILY TRAINING"
        title="CCC Daily Chess Lesson"
        description="A featured daily topic to keep your learning consistent."
      />

      <div className="learn-daily-card">
        <span>♞</span>
        <small>DAILY LESSON</small>
        <h3>Why Piece Development Matters</h3>
        <p>
          Learn how developing pieces helps create coordination, control,
          and attacking opportunities.
        </p>

        <button
          className="learn-primary-btn"
          onClick={() => setDailyDone(true)}
        >
          {dailyDone ? (
            <>
              <Check size={16} /> Completed
            </>
          ) : (
            <>
              <Play size={15} /> Mark as Completed
            </>
          )}
        </button>
      </div>
    </>
  )
}
