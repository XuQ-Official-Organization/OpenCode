import { useMemo } from 'react'

export const GLASS_REFRACTION_FILTER_ID = 'cx-glass-refraction'

/**
 * Builds a radial displacement map (white centre → black edges) on a
 * canvas and exposes it as an SVG filter usable from CSS:
 *   backdrop-filter: url(#cx-glass-refraction) blur(...)
 * Chromium/Android Chrome support SVG filter references in
 * backdrop-filter; other browsers simply drop that declaration and
 * keep the blur-only fallback layered underneath.
 */
export function buildDisplacementMapDataUrl(size = 256): string | null {
  try {
    if (typeof document === 'undefined') return null
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const context = canvas.getContext('2d')
    if (!context) return null
    const radius = size / 2
    const gradient = context.createRadialGradient(
      radius,
      radius,
      radius * 0.35,
      radius,
      radius,
      radius,
    )
    gradient.addColorStop(0, '#ffffff')
    gradient.addColorStop(0.62, '#9a9a9a')
    gradient.addColorStop(1, '#000000')
    context.fillStyle = gradient
    context.fillRect(0, 0, size, size)
    return canvas.toDataURL('image/png')
  } catch {
    return null
  }
}

function GlassRefractionFilter() {
  const mapUrl = useMemo(() => buildDisplacementMapDataUrl(), [])

  if (!mapUrl) return null

  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width="0"
      height="0"
      style={{ position: 'absolute' }}
    >
      <filter
        id={GLASS_REFRACTION_FILTER_ID}
        x="-20%"
        y="-20%"
        width="140%"
        height="140%"
        colorInterpolationFilters="sRGB"
      >
        <feImage
          href={mapUrl}
          x="0"
          y="0"
          width="256"
          height="256"
          preserveAspectRatio="none"
          result="glass-map"
        />
        <feDisplacementMap
          in="SourceGraphic"
          in2="glass-map"
          scale="30"
          xChannelSelector="R"
          yChannelSelector="G"
        />
      </filter>
    </svg>
  )
}

export default GlassRefractionFilter
