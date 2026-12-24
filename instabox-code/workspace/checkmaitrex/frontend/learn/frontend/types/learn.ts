import type { LucideIcon } from 'lucide-react'

export type Course = {
  id: number
  title: string
  category: string
  level: string
  instructor: string
  lessons: number
  completed: number
  icon: string
  description: string
}

export type LearnCategory = {
  name: string
  icon: string
  description: string
}

export type LearningTool = {
  title: string
  subtitle: string
  icon: LucideIcon
  panel: LearnPanelKey
}

export type DictionaryEntry = {
  term: string
  definition: string
}

export type LearnPanelKey =
  | 'daily'
  | 'practice'
  | 'notes'
  | 'achievements'
  | 'masterclass'
  | 'openings'
  | 'quiz'
  | 'games'
  | 'path'
  | 'dictionary'
  | 'ask'
  | 'certificates'
  | 'library'
  | 'downloads'
  | 'later'
  | 'dashboard'
