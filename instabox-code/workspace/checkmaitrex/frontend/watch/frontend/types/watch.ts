export type WatchCategory =
  | 'All'
  | 'Events'
  | 'News'
  | 'Live'
  | 'Highlights'
  | 'Interviews'
  | 'Premieres'

export type WatchItem = {
  id: number
  title: string
  description: string
  category: Exclude<WatchCategory, 'All'>
  duration: string
  views: string
  date: string
  thumbnail: string
  featured?: boolean
  live?: boolean
}
