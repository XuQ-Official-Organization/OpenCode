import type { PuzzleArea } from '../data'
import './FirstLandsMap.css'

type FirstLandsMapProps = {
  areas: PuzzleArea[]
  onSelectArea: (area: PuzzleArea) => void
}

const territories = [
  {
    id: 'frontier',
    name: 'The Green Frontier',
    description: 'Open meadows, first settlements, and frontier defenses.',
    range: '001–004',
    start: 1,
    end: 4,
    landmark: 'The First Gateway',
  },
  {
    id: 'riverlands',
    name: 'The Riverlands',
    description: 'Riverside villages, stone crossings, and fortified waterways.',
    range: '005–008',
    start: 5,
    end: 8,
    landmark: 'Rivermarch Tower',
  },
  {
    id: 'highlands',
    name: 'The Highland Reach',
    description: 'Wind-swept hills, mountain settlements, and high fortresses.',
    range: '009–012',
    start: 9,
    end: 12,
    landmark: 'Highwarden Bastion',
  },
  {
    id: 'old-kingdom',
    name: 'The Old Kingdom',
    description: 'Historic stone boroughs, royal estates, and ancient walls.',
    range: '013–016',
    start: 13,
    end: 16,
    landmark: 'Kingswatch Keep',
  },
  {
    id: 'first-crown',
    name: 'The First Crown',
    description: 'The final approach to the grand capital and royal citadel.',
    range: '017–020',
    start: 17,
    end: 20,
    landmark: 'Eternal Crown Citadel',
  },
]

const areaLandmarks: Record<number, string> = {
  1: 'The First Gateway',
  2: 'Frontier Watchtower',
  3: "King's Square",
  4: 'First Citadel',
  5: 'Willowbank Mill',
  6: 'Great Crossing',
  7: 'Millhaven Watermill',
  8: 'Rivermarch Tower',
  9: 'Windcrest Lookout',
  10: 'Eaglewatch Tower',
  11: 'Stonepeak Hall',
  12: 'Highwarden Bastion',
  13: 'Oldstone Monument',
  14: 'Crownfield Manor',
  15: 'Grandwall Gate',
  16: 'Kingswatch Keep',
  17: 'Goldencrest Palace',
  18: 'Highcrown Monument',
  19: 'Everstone Castle',
  20: 'Eternal Crown Citadel',
}

const areaKinds: Record<number, string> = {
  1: 'village',
  2: 'fort',
  3: 'town',
  4: 'castle',
  5: 'river',
  6: 'bridge',
  7: 'mill',
  8: 'keep',
  9: 'hill',
  10: 'cliff',
  11: 'mountain',
  12: 'bastion',
  13: 'ruins',
  14: 'estate',
  15: 'wall',
  16: 'royal',
  17: 'garden',
  18: 'monument',
  19: 'city',
  20: 'capital',
}

function AreaScene({ number }: { number: number }) {
  const kind = areaKinds[number] ?? 'village'

  return (
    <span
      className={`cx-fl-scene scene-${kind}`}
      data-kind={kind}
      aria-hidden="true"
    >
      <span className="cx-fl-scene-sky" />
      <span className="cx-fl-sun" />

      <span className="cx-fl-terrain">
        <i className="terrain-top" />
        <i className="terrain-left" />
        <i className="terrain-right" />
      </span>

      <span className="cx-fl-path" />
      <span className="cx-fl-water" />

      <span className="cx-fl-tree tree-one">
        <i />
        <b />
      </span>
      <span className="cx-fl-tree tree-two">
        <i />
        <b />
      </span>
      <span className="cx-fl-tree tree-three">
        <i />
        <b />
      </span>

      <span className="cx-fl-building building-main">
        <i className="building-roof" />
        <i className="building-front" />
        <i className="building-side" />
        <i className="building-door" />
        <i className="building-window window-one" />
        <i className="building-window window-two" />
      </span>

      <span className="cx-fl-building building-small">
        <i className="building-roof" />
        <i className="building-front" />
        <i className="building-side" />
      </span>

      <span className="cx-fl-tower">
        <i className="tower-roof" />
        <i className="tower-body" />
        <i className="tower-shadow" />
      </span>

      <span className="cx-fl-scene-landmark">
        {number === 20 ? '✦' : '◆'}
      </span>

      <span className="cx-fl-scene-number">
        {String(number).padStart(3, '0')}
      </span>
    </span>
  )
}

function FirstLandsMap({ areas, onSelectArea }: FirstLandsMapProps) {
  return (
    <section
      className="cx-firstlands-map"
      aria-label="The First Lands isometric world map"
    >
      <header className="cx-fl-heading">
        <div className="cx-fl-heading-copy">
          <span className="cx-fl-eyebrow">
            REGION 01 · THE ISOMETRIC WORLD
          </span>
          <h2>The First Lands</h2>
          <p>
            Travel from the green frontier to the first royal capital.
            Explore every territory along the way.
          </p>
        </div>

        <div className="cx-fl-total">
          <div>
            <strong>20</strong>
            <span>AREAS</span>
          </div>
          <i />
          <div>
            <strong>200</strong>
            <span>LEVELS</span>
          </div>
        </div>
      </header>

      <div className="cx-fl-map-guide">
        <span><i className="guide-area" /> Area location</span>
        <span><i className="guide-landmark" /> Major landmark</span>
        <span className="cx-fl-swipe-label">SWIPE TO EXPLORE <b>→</b></span>
      </div>

      <div
        className="cx-fl-viewport"
        role="region"
        aria-label="Scrollable First Lands world map"
        tabIndex={0}
      >
        <div className="cx-fl-world">
          <div className="cx-fl-world-backdrop" />

          <div className="cx-fl-world-route" aria-hidden="true">
            <span className="route-line route-one" />
            <span className="route-line route-two" />
            <span className="route-line route-three" />
            <span className="route-line route-four" />
          </div>

          {territories.map((territory, territoryIndex) => {
            const territoryAreas = areas.filter(
              (area) =>
                area.number >= territory.start &&
                area.number <= territory.end
            )

            return (
              <section
                className={`cx-fl-territory ${territory.id}`}
                key={territory.id}
                aria-label={territory.name}
              >
                <header className="cx-fl-territory-heading">
                  <div>
                    <span className="cx-fl-territory-kicker">
                      TERRITORY {String(territoryIndex + 1).padStart(2, '0')}
                      {' · '}AREAS {territory.range}
                    </span>
                    <h3>{territory.name}</h3>
                    <p>{territory.description}</p>
                  </div>
                  <span className="cx-fl-territory-number">
                    {String(territoryIndex + 1).padStart(2, '0')}
                  </span>
                </header>

                <div className="cx-fl-area-grid">
                  {territoryAreas.map((area, index) => (
                    <button
                      type="button"
                      key={area.id}
                      className={`cx-fl-area area-${String(area.number).padStart(3, '0')} ${index % 2 === 0 ? 'area-raised' : 'area-lower'}`}
                      onClick={() => onSelectArea(area)}
                    >
                      <AreaScene number={area.number} />

                      <span className="cx-fl-area-info">
                        <span className="cx-fl-area-number">
                          AREA {String(area.number).padStart(3, '0')}
                        </span>
                        <strong>{area.name}</strong>
                        <span className="cx-fl-area-landmark">
                          <i />
                          {areaLandmarks[area.number]}
                        </span>
                        <span className="cx-fl-area-levels">
                          {area.levels.length} LEVELS
                        </span>
                      </span>
                    </button>
                  ))}
                </div>

                <div className="cx-fl-territory-landmark">
                  <span>✦</span>
                  <div>
                    <small>MAJOR TERRITORY LANDMARK</small>
                    <strong>{territory.landmark}</strong>
                  </div>
                </div>

                <div className="cx-fl-territory-ground" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </div>
              </section>
            )
          })}
        </div>
      </div>

      <footer className="cx-fl-footer">
        <span>THE FIRST LANDS</span>
        <span>THE JOURNEY BEGINS HERE</span>
      </footer>
    </section>
  )
}

export default FirstLandsMap
