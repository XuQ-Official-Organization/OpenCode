
import { useState } from 'react'
import { CourseCard } from '../CourseCard'
import { PanelIntro } from '../PanelIntro'
import { courses } from '../../data/courses'
import { levels } from '../../data/levels'
import { panelTitles } from '../../data/panelTitles'
import type { Course } from '../../types/learn'

type LibraryPanelProps = {
  panel: 'library' | 'downloads' | 'later'
  filteredCourses: Course[]
}

export function LibraryPanel({ panel, filteredCourses }: LibraryPanelProps) {
  const [filter, setFilter] = useState('All')
  const [dailyDone, setDailyDone] = useState(false)

  const list =
    panel === 'downloads'
      ? courses.slice(0, 1)
      : panel === 'later'
        ? courses.filter(course => course.id === 2)
        : filteredCourses

  const visible = list.filter(course => filter === 'All' || course.level === filter)

  return (
    <>
      <PanelIntro
        eyebrow="CheckmaîtréX Chess Academy"
        title={panelTitles[panel]}
        description="Explore structured lessons and build your chess knowledge."
      />
      <div className="learn-panel-filters">
        {['All', ...levels].map(level => (
          <button
            className={filter === level ? 'active' : ''}
            key={level}
            onClick={() => setFilter(level)}
          >
            {level}
          </button>
        ))}
      </div>
      <div className="learn-course-list">
        {visible.map(course => (
          <CourseCard
            key={course.id}
            course={course}
            saved={false}
            onSave={() => {}}
            onOpen={() => setDailyDone(true)}
          />
        ))}
      </div>
      {dailyDone && (
        <p className="learn-inline-notice">
          Sample lesson selected. Lesson player will be connected in a later phase.
        </p>
      )}
    </>
  )
}
