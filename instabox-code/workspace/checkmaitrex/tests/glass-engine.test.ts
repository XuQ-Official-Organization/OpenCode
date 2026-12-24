import { describe, expect, test } from 'bun:test'
import { detectGlassQuality } from '../frontend/shared/components/glass/glassQuality'
import { glassLightPercent } from '../frontend/shared/components/glass/useGlassInteraction'
import { buildDisplacementMapDataUrl } from '../frontend/shared/components/glass/GlassRefractionFilter'

describe('glass quality tiers', () => {
  test('low-end devices get the opaque low tier', () => {
    expect(detectGlassQuality({ hardwareConcurrency: 2 })).toBe('low')
    expect(detectGlassQuality({ deviceMemory: 1 })).toBe('low')
  })

  test('reduced motion and Save-Data force low', () => {
    expect(
      detectGlassQuality({ hardwareConcurrency: 8, deviceMemory: 8, reducedMotion: true }),
    ).toBe('low')
    expect(
      detectGlassQuality({ hardwareConcurrency: 8, deviceMemory: 8, saveData: true }),
    ).toBe('low')
  })

  test('strong devices get high, unknowns default to medium', () => {
    expect(
      detectGlassQuality({ hardwareConcurrency: 8, deviceMemory: 6 }),
    ).toBe('high')
    // Modern Android phones (8 cores / 8 GiB class, incl. memory-unknown
    // Chromium builds) must reach the refraction tier.
    expect(detectGlassQuality({ hardwareConcurrency: 4 })).toBe('high')
    expect(detectGlassQuality({})).toBe('medium')
    expect(
      detectGlassQuality({ hardwareConcurrency: 4, deviceMemory: 2 }),
    ).toBe('medium')
  })
})

describe('touch illumination geometry', () => {
  const rect = { left: 100, top: 50, width: 200, height: 100 }

  test('centre pointer maps to 50/50', () => {
    expect(glassLightPercent(200, 100, rect)).toEqual({ x: 50, y: 50 })
  })

  test('corners clamp to 0–100', () => {
    expect(glassLightPercent(100, 50, rect)).toEqual({ x: 0, y: 0 })
    expect(glassLightPercent(300, 150, rect)).toEqual({ x: 100, y: 100 })
    expect(glassLightPercent(9999, -50, rect)).toEqual({ x: 100, y: 0 })
  })

  test('degenerate rect falls back to centre', () => {
    expect(
      glassLightPercent(10, 10, { left: 0, top: 0, width: 0, height: 0 }),
    ).toEqual({ x: 50, y: 50 })
  })
})

describe('refraction filter', () => {
  test('displacement map builder degrades safely without a DOM canvas', () => {
    const url = buildDisplacementMapDataUrl()
    // In Bun there is no document, so the builder must return null rather
    // than throw; in a browser it returns a PNG data URL.
    expect(url === null || url.startsWith('data:image/png')).toBe(true)
  })
})
