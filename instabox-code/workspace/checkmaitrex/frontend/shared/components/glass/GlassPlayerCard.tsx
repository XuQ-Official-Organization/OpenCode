type Props = {
  name: string
  avatarGlyph: string
  capturedGlyphs?: string[]
  /** Pre-formatted edge text such as "+1.5", or null to hide. */
  materialEdge?: string | null
  clockText?: string | null
  clockActive?: boolean
  capturedLabel?: string
}

/** Player bar used above/below the chessboard (name, captures, clock). */
function GlassPlayerCard({
  name,
  avatarGlyph,
  capturedGlyphs = [],
  materialEdge = null,
  clockText = null,
  clockActive = false,
  capturedLabel = 'Pieces captured by this player',
}: Props) {
  return (
    <div className="glass-panel glass-player-card">
      <span className="glass-player-avatar" aria-hidden="true">
        {avatarGlyph}
      </span>
      <strong>{name}</strong>
      <span className="glass-player-captured" role="img" aria-label={capturedLabel}>
        {capturedGlyphs.map((glyph, i) => (
          <span key={i}>{glyph}</span>
        ))}
        {materialEdge && (
          <span className="glass-player-material">{materialEdge}</span>
        )}
      </span>
      {clockText !== null && (
        <span
          className={`glass-player-clock${clockActive ? ' is-active' : ''}`}
        >
          {clockText}
        </span>
      )}
    </div>
  )
}

export default GlassPlayerCard
