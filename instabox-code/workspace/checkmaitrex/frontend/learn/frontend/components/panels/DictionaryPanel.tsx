
import { Search } from 'lucide-react'
import { PanelIntro } from '../PanelIntro'

type DictionaryPanelProps = {
  dictionarySearch: string
  setDictionarySearch: (value: string) => void
  filteredDictionary: string[][]
}

export function DictionaryPanel({
  dictionarySearch,
  setDictionarySearch,
  filteredDictionary
}: DictionaryPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="CHESS KNOWLEDGE"
        title="CCC Chess Dictionary"
        description="Search common chess terms and their meanings."
      />
      <div className="learn-search-box">
        <Search size={17} />
        <input
          value={dictionarySearch}
          onChange={event => setDictionarySearch(event.target.value)}
          placeholder="Search chess terms..."
        />
      </div>
      <div className="learn-dictionary-list">
        {filteredDictionary.map(([term, definition]) => (
          <article key={term}>
            <strong>{term}</strong>
            <p>{definition}</p>
          </article>
        ))}
        {!filteredDictionary.length && <p>No matching terms found.</p>}
      </div>
    </>
  )
}
