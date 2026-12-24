import { Bookmark, ChevronRight } from 'lucide-react'
import type { Course } from '../types/learn'

export function CourseCard({
  course,
  saved,
  onSave,
  onOpen
}: {
  course: Course
  saved: boolean
  onSave: () => void
  onOpen: () => void
}) {
  const percent = Math.round((course.completed / course.lessons) * 100)

  return (
    <article className="learn-course-card">
      <div className="learn-course-thumb"><span>{course.icon}</span></div>
      <div className="learn-course-info">
        <div className="learn-course-tags"><span>{course.category}</span><span>{course.level}</span></div>
        <h3>{course.title}</h3>
        <p>{course.instructor} · {course.lessons} Lessons</p>
        <div className="learn-progress-bar"><span style={{ width: `${percent}%` }} /></div>
        <small>{course.completed} of {course.lessons} lessons completed</small>
        <button className="learn-course-open" onClick={onOpen}>Continue <ChevronRight size={14} /></button>
      </div>
      <button className={`learn-save-btn ${saved ? 'is-saved' : ''}`} onClick={onSave} aria-label="Save course">
        <Bookmark size={17} fill={saved ? 'currentColor' : 'none'} />
      </button>
    </article>
  )
}
