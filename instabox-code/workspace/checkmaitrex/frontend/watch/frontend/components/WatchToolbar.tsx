import { Search, X } from 'lucide-react'
import type { WatchCategory } from '../types/watch'

type WatchToolbarProps = {
  categories: WatchCategory[]
  activeCategory: WatchCategory
  searchQuery: string
  onCategoryChange: (category: WatchCategory) => void
  onSearchChange: (query: string) => void
}

function WatchToolbar({
  categories,
  activeCategory,
  searchQuery,
  onCategoryChange,
  onSearchChange,
}: WatchToolbarProps) {
  return (
    <div className="cx-watch-toolbar">
      <div className="cx-watch-category-list">
        {categories.map((category) => (
          <button
            key={category}
            className={`cx-watch-category ${
              activeCategory === category ? 'active' : ''
            }`}
            onClick={() => onCategoryChange(category)}
          >
            {category}
          </button>
        ))}
      </div>

      <label className="cx-watch-search">
        <Search size={17} />
        <input
          type="search"
          value={searchQuery}
          onChange={(event) =>
            onSearchChange(event.target.value)
          }
          placeholder="Search videos..."
          aria-label="Search videos"
        />
        {searchQuery && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => onSearchChange('')}
          >
            <X size={15} />
          </button>
        )}
      </label>
    </div>
  )
}

export default WatchToolbar
