import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import GlassBadge from '../frontend/shared/components/glass/GlassBadge'
import GlassButton from '../frontend/shared/components/glass/GlassButton'
import GlassModal from '../frontend/shared/components/glass/GlassModal'
import GlassPanel from '../frontend/shared/components/glass/GlassPanel'
import GlassPlayerCard from '../frontend/shared/components/glass/GlassPlayerCard'
import GlassToggle from '../frontend/shared/components/glass/GlassToggle'

describe('Liquid Glass components', () => {
  test('GlassButton primary variant carries brand class', () => {
    const html = renderToStaticMarkup(
      createElement(GlassButton, { variant: 'primary' }, 'Play'),
    )
    expect(html).toContain('glass-button-primary')
    expect(html).toContain('Play')
    expect(html).toContain('type="button"')
  })

  test('GlassPanel applies the requested material level', () => {
    const html = renderToStaticMarkup(
      createElement(GlassPanel, { level: 2 }, 'content'),
    )
    expect(html).toContain('glass-level-2')
    expect(html).toContain('glass-panel')
  })

  test('GlassBadge exposes tone for styling', () => {
    const html = renderToStaticMarkup(
      createElement(GlassBadge, { tone: 'gold' }, 'SAMPLE'),
    )
    expect(html).toContain('data-tone="gold"')
    expect(html).toContain('SAMPLE')
  })

  test('GlassModal renders a labelled dialog only when open', () => {
    const open = renderToStaticMarkup(
      createElement(
        GlassModal,
        { open: true, onClose: () => {}, label: 'Test dialog' },
        'inside',
      ),
    )
    expect(open).toContain('role="dialog"')
    expect(open).toContain('aria-label="Test dialog"')
    expect(open).toContain('tabindex="-1"')
    expect(open).toContain('inside')

    const closed = renderToStaticMarkup(
      createElement(
        GlassModal,
        { open: false, onClose: () => {}, label: 'Test dialog' },
        'inside',
      ),
    )
    expect(closed).toBe('')
  })

  test('GlassToggle is a real checkbox with its label', () => {
    const html = renderToStaticMarkup(
      createElement(GlassToggle, {
        checked: true,
        onChange: () => {},
        label: 'Reduce motion',
      }),
    )
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('checked=""')
    expect(html).toContain('Reduce motion')
  })

  test('GlassPlayerCard shows name, captures, and clock', () => {
    const html = renderToStaticMarkup(
      createElement(GlassPlayerCard, {
        name: 'VisualBot',
        avatarGlyph: '♟',
        capturedGlyphs: ['♙'],
        materialEdge: '+1.0',
        clockText: '09:41',
        clockActive: true,
      }),
    )
    expect(html).toContain('VisualBot')
    expect(html).toContain('09:41')
    expect(html).toContain('is-active')
  })
})

describe('Liquid Glass design tokens', () => {
  const css = readFileSync(
    new URL('../frontend/shared/styles/liquid-glass.css', import.meta.url),
    'utf8',
  )

  test('all five material levels are defined', () => {
    for (const level of [1, 2, 3, 4]) {
      expect(css).toContain(`.glass-level-${level}`)
    }
  })

  test('semantic brand tokens derive from the --cx palette', () => {
    expect(css).toContain('--color-accent: var(--cx-gold)')
    expect(css).toContain('--color-text-primary: var(--cx-text)')
    expect(css).toContain('--board-light:')
    expect(css).toContain('--board-check:')
  })

  test('fallbacks exist for forced-colors and reduced motion', () => {
    expect(css).toContain('@media (forced-colors: active)')
    expect(css).toContain("@media (prefers-reduced-motion: reduce)")
    expect(css).toContain("[data-motion='reduced']")
    expect(css).toContain('@supports (backdrop-filter: blur(1px))')
  })
})
