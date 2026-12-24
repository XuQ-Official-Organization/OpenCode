import { useRef, useState } from 'react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { useNavigate } from 'react-router-dom'
import { ArrowLeft } from 'lucide-react'
import ChessBoard from '../../../shared/components/chess/ChessBoard'
import GlassButton from '../../../shared/components/glass/GlassButton'
import GlassPanel from '../../../shared/components/glass/GlassPanel'
import GlassToggle from '../../../shared/components/glass/GlassToggle'
import LiquidGlassSurface from '../../../shared/components/glass/LiquidGlassSurface'
import {
  currentGlassQuality,
  type GlassQuality,
} from '../../../shared/components/glass/glassQuality'
import {
  glassLightPercent,
  type GlassLightPosition,
} from '../../../shared/components/glass/useGlassInteraction'
import { createGame } from '../../../shared/chess/engine'
import '../styles/LiquidGlassLab.css'

const TILE_BACKGROUNDS = [
  { id: 'light', className: 'cx-lab-bg-light', label: 'Light background' },
  { id: 'dark', className: 'cx-lab-bg-dark', label: 'Dark background' },
  { id: 'color', className: 'cx-lab-bg-color', label: 'Colourful background' },
  { id: 'texture', className: 'cx-lab-bg-texture', label: 'Chess-check texture' },
  { id: 'animated', className: 'cx-lab-bg-animated', label: 'Animated gradient' },
]

function LiquidGlassLabPage() {
  const navigate = useNavigate()
  const [lightPos, setLightPos] = useState<GlassLightPosition & { press: string }>({
    x: 50,
    y: 50,
    press: '0',
  })
  const [puck, setPuck] = useState({ x: 24, y: 24, dragging: false })
  const dragRef = useRef<{ offsetX: number; offsetY: number } | null>(null)
  const stageRef = useRef<HTMLDivElement>(null)
  const [menuOpen, setMenuOpen] = useState(false)
  const [scrolled, setScrolled] = useState(false)
  const [quality, setQuality] = useState<GlassQuality>(() => currentGlassQuality())
  const [forceOpaque, setForceOpaque] = useState(false)

  const boardGame = createGame()

  function updateLight(event: ReactPointerEvent<HTMLDivElement>, press: string) {
    const rect = event.currentTarget.getBoundingClientRect()
    const pos = glassLightPercent(event.clientX, event.clientY, rect)
    setLightPos({ ...pos, press })
  }

  function setTier(tier: GlassQuality) {
    document.documentElement.dataset.glassQuality = tier
    setQuality(tier)
  }

  function onPuckDown(event: ReactPointerEvent<HTMLDivElement>) {
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage) return
    dragRef.current = {
      offsetX: event.clientX - stage.left - puck.x,
      offsetY: event.clientY - stage.top - puck.y,
    }
    event.currentTarget.setPointerCapture(event.pointerId)
    setPuck((p) => ({ ...p, dragging: true }))
  }

  function onPuckMove(event: ReactPointerEvent<HTMLDivElement>) {
    const stage = stageRef.current?.getBoundingClientRect()
    if (!stage || !dragRef.current) return
    const x = Math.min(
      Math.max(0, event.clientX - stage.left - dragRef.current.offsetX),
      stage.width - 104,
    )
    const y = Math.min(
      Math.max(0, event.clientY - stage.top - dragRef.current.offsetY),
      stage.height - 64,
    )
    setPuck({ x, y, dragging: true })
  }

  function onPuckRelease() {
    dragRef.current = null
    // Spring back to the resting position (CSS spring transition applies
    // automatically because `dragging` turns the transition back on).
    setPuck({ x: 24, y: 24, dragging: false })
  }

  return (
    <main className={`cx-lab-page${forceOpaque ? ' cx-lab-force-opaque' : ''}`}>
      <header className="cx-game-header">
        <GlassButton onClick={() => navigate(-1)} aria-label="Back">
          <ArrowLeft size={17} /> Back
        </GlassButton>
        <h1>Liquid Glass Lab</h1>
        <span style={{ width: 92 }} />
      </header>

      <section className="glass-panel cx-lab-section">
        <h2>1 · Same glass, different backgrounds</h2>
        <p>
          One refracting surface (Level 2 + SVG displacement on high quality)
          over light, dark, colourful, textured, animated, and board-like
          backgrounds. On Chromium the backdrop is genuinely displaced; on
          other browsers it degrades to blur automatically.
        </p>
        <div className="cx-lab-tile-grid">
          {TILE_BACKGROUNDS.map((tile) => (
            <div key={tile.id} className={`cx-lab-tile ${tile.className}`}>
              <LiquidGlassSurface preset="card" className="cx-lab-tile-puck glass-refract">
                {tile.label}
              </LiquidGlassSurface>
            </div>
          ))}
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>2 · Touch-responsive illumination</h2>
        <p>
          Press and drag inside the panel: the highlight follows your finger
          (drives <code>--glass-light-x/y</code> and <code>--glass-press</code>
          via <code>useGlassInteraction</code>) and the surface deforms
          subtly while pressed.
        </p>
        <LiquidGlassSurface
          preset="card"
          interactive
          className="cx-lab-touch-area glass-refract"
          onPointerDown={(e) => updateLight(e, '1')}
          onPointerMove={(e) => updateLight(e, '1')}
          onPointerUp={(e) => updateLight(e, '0')}
          onPointerCancel={(e) => updateLight(e, '0')}
        >
          <div>
            <strong>Press and drag here</strong>
            <div className="cx-lab-readout">
              light → x {lightPos.x}% · y {lightPos.y}% · press {lightPos.press}
            </div>
          </div>
        </LiquidGlassSurface>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>3 · Drag deformation with spring return</h2>
        <p>
          Drag the puck anywhere in the stage. On release it springs back to
          rest with the shared spring curve — no wobble loop, no drift.
        </p>
        <div ref={stageRef} className="cx-lab-drag-stage">
          <div
            className="glass-floating glass-refract cx-lab-puck"
            style={{
              transform: `translate(${puck.x}px, ${puck.y}px) scale(${puck.dragging ? 1.06 : 1})`,
              transition: puck.dragging
                ? 'none'
                : 'transform 550ms var(--spring-enter)',
              touchAction: 'none',
            }}
            onPointerDown={onPuckDown}
            onPointerMove={onPuckMove}
            onPointerUp={onPuckRelease}
            onPointerCancel={onPuckRelease}
            role="slider"
            aria-label="Draggable glass puck. Release to spring back. Arrow keys move it."
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((puck.x / 400) * 100)}
            aria-valuetext={puck.dragging ? 'dragging' : 'at rest'}
            tabIndex={0}
            onKeyDown={(event) => {
              const stage = stageRef.current?.getBoundingClientRect()
              if (!stage) return
              const step = 12
              let handled = true
              setPuck((p) => {
                let { x, y } = p
                if (event.key === 'ArrowLeft') x -= step
                else if (event.key === 'ArrowRight') x += step
                else if (event.key === 'ArrowUp') y -= step
                else if (event.key === 'ArrowDown') y += step
                else handled = false
                return {
                  x: Math.min(Math.max(0, x), stage.width - 104),
                  y: Math.min(Math.max(0, y), stage.height - 64),
                  dragging: p.dragging,
                }
              })
              if (handled) event.preventDefault()
            }}
          >
            Drag me
          </div>
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>4 · Morphing contextual menu</h2>
        <p>
          The panel emerges from its button with a spring morph
          (scale + lift from the top-left origin) instead of popping in.
        </p>
        <div className="cx-lab-morph-wrap">
          <GlassButton variant="primary" onClick={() => setMenuOpen((o) => !o)} aria-expanded={menuOpen}>
            {menuOpen ? 'Close menu' : 'Open morphing menu'}
          </GlassButton>
          {menuOpen && (
            <GlassPanel level={3} className="cx-lab-morph-panel glass-morph-in">
              <ul>
                <li><strong>Contextual glass surface</strong></li>
                <li>Level 3 floating material</li>
                <li>Spring entry animation</li>
                <li>Dismisses with the same button</li>
              </ul>
            </GlassPanel>
          )}
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>5 · Scroll-aware glass + edge fade</h2>
        <p>
          Scroll the box: the mini toolbar gains elevation/contrast while
          scrolled, and the content fades at the scroll edges.
        </p>
        <div className="cx-lab-scroll-stage">
          <div
            className={`glass-floating cx-lab-scroll-mini${scrolled ? ' is-scrolled' : ''}`}
          >
            <span>Mini toolbar</span>
            <span>{scrolled ? 'elevated' : 'at rest'}</span>
          </div>
          <div
            className="glass-edge-fade-y cx-lab-scroll-box"
            tabIndex={0}
            aria-label="Scrollable demonstration content"
            onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 12)}
          >
            {Array.from({ length: 14 }, (_, i) => (
              <p key={i}>Scroll line {i + 1} — content passing under glass.</p>
            ))}
          </div>
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>6 · Chromatic edge sample</h2>
        <p>RGB-split text over the colourful tile shows controlled chromatic aberration.</p>
        <div className="cx-lab-tile cx-lab-bg-color">
          <LiquidGlassSurface preset="card" className="cx-lab-tile-puck glass-refract">
            <span className="cx-lab-chromatic">LIQUID GLASS</span>
          </LiquidGlassSurface>
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>7 · Quality tiers & fallbacks</h2>
        <p>
          Current tier: <strong>{quality}</strong>. High enables SVG backdrop
          refraction (Chromium), medium is blur-only, low is fully opaque
          with zero backdrop-filter cost. Detection uses real device signals
          (cores, memory, Save-Data, reduced motion).
        </p>
        <div className="cx-lab-quality-row">
          {(['low', 'medium', 'high'] as GlassQuality[]).map((tier) => (
            <GlassButton
              key={tier}
              variant={quality === tier ? 'primary' : 'default'}
              onClick={() => setTier(tier)}
            >
              {tier}
            </GlassButton>
          ))}
          <GlassToggle
            checked={forceOpaque}
            onChange={setForceOpaque}
            label="Force opaque fallback (simulate no backdrop-filter)"
          />
        </div>
      </section>

      <section className="glass-panel cx-lab-section">
        <h2>8 · Chessboard protection</h2>
        <p>
          The board itself never refracts: solid squares, readable pieces,
          glass only in the surrounding frame.
        </p>
        <div className="cx-lab-board-tile">
          <ChessBoard
            game={boardGame}
            orientation="w"
            selectedSquare={null}
            legalTargets={[]}
            lastMove={null}
            interactive={false}
            onSquareClick={() => {}}
            onDropMove={() => {}}
          />
        </div>
      </section>
    </main>
  )
}

export default LiquidGlassLabPage
