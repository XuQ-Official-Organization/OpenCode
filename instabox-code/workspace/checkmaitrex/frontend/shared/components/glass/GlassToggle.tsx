import type { ReactNode } from 'react'

type Props = {
  checked: boolean
  onChange: (checked: boolean) => void
  label: ReactNode
  disabled?: boolean
}

/** Accessible switch built on a real checkbox (keyboard + screen-reader friendly). */
function GlassToggle({ checked, onChange, label, disabled = false }: Props) {
  return (
    <label className="glass-toggle">
      <input
        type="checkbox"
        className="glass-toggle-input"
        checked={checked}
        disabled={disabled}
        onChange={(event) => onChange(event.target.checked)}
      />
      <span>{label}</span>
    </label>
  )
}

export default GlassToggle
