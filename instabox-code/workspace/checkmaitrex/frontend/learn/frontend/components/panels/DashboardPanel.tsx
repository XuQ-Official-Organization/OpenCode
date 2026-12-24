
import { BookOpen, Check, Flame, Trophy } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'
import { StatCard } from '../StatCard'

export function DashboardPanel() {
  return (
    <>
      <PanelIntro
        eyebrow="YOUR PROGRESS"
        title="My Learning Dashboard"
        description="A snapshot of your chess education and study activity."
      />
      <div className="learn-dashboard-cards">
        <StatCard icon={<BookOpen />} value="6" label="Courses" />
        <StatCard icon={<Check />} value="6" label="Lessons completed" />
        <StatCard icon={<Flame />} value="1" label="Learning streak" />
        <StatCard icon={<Trophy />} value="2" label="Achievements" />
      </div>
      <div className="learn-panel-card">
        <h3>Overall Learning Progress</h3>
        <div className="learn-progress-bar"><span style={{ width: '18%' }} /></div>
        <p>6 sample lessons completed across your courses.</p>
      </div>
      <div className="learn-panel-card">
        <h3>Continue your journey</h3>
        <p>Chess Opening Fundamentals · 3 of 8 lessons completed</p>
        <p>Tactical Thinking · 3 of 12 lessons completed</p>
      </div>
      <div className="learn-panel-card">
        <h3>Recommended next step</h3>
        <p>Continue studying opening principles before moving to advanced variations.</p>
      </div>
    </>
  )
}
