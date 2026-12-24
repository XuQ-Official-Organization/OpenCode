
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, X } from 'lucide-react'
import type { ProfileSelectorProps } from '../types/profileTypes'
import '../styles/ProfileSelectors.css'

export default function ProfileOptionSelector({
  label,
  value,
  options,
  description,
  onChange,
}: ProfileSelectorProps) {
  const [open, setOpen] = useState(false)
useEffect(() => {
  if (!open) return

  const scrollY = window.scrollY

  const previousBodyPosition = document.body.style.position
  const previousBodyTop = document.body.style.top
  const previousBodyWidth = document.body.style.width
  const previousBodyOverflow = document.body.style.overflow
  const previousHtmlOverflow =
    document.documentElement.style.overflow

  document.body.style.position = 'fixed'
  document.body.style.top = `-${scrollY}px`
  document.body.style.width = '100%'
  document.body.style.overflow = 'hidden'
  document.documentElement.style.overflow = 'hidden'

  return () => {
    document.body.style.position = previousBodyPosition
    document.body.style.top = previousBodyTop
    document.body.style.width = previousBodyWidth
    document.body.style.overflow = previousBodyOverflow
    document.documentElement.style.overflow =
      previousHtmlOverflow

    window.scrollTo(0, scrollY)
  }
}, [open])

  useEffect(() => {
    if (!open) return

    const previousFocus = document.activeElement as HTMLElement | null
    const dialog = document.querySelector<HTMLElement>(
      '.cx-profile-selector-dialog'
    )
    if (!dialog) return

    const focusableSelector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    const getFocusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector))

    ;(getFocusable()[0] || dialog).focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        return
      }

      if (event.key !== 'Tab') return
      const focusable = getFocusable()
      if (!focusable.length) {
        event.preventDefault()
        dialog.focus()
        return
      }

      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      previousFocus?.focus()
    }
  }, [open])

  const selectedOption =
    options.find((option) => option.value === value) ??
    options[0]

  const chooseOption = (nextValue: string) => {
    onChange(nextValue)
    setOpen(false)
  }

  return (
    <section className="cx-profile-selector-field">
      <span className="cx-profile-selector-label">
        {label}
      </span>

      <button
        type="button"
        className="cx-profile-selector-trigger"
        onClick={() => setOpen(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
      >
        {label === 'Profile Border' && (
          <span
            className="cx-profile-border-swatch"
            data-border={selectedOption?.value ?? value}
            aria-hidden="true"
          />
        )}
        <span className="cx-profile-selector-trigger-text">
          <strong>
            {selectedOption?.label ?? value}
          </strong>

          {selectedOption?.description && (
            <small>{selectedOption.description}</small>
          )}
        </span>

        <ChevronDown size={19} />
      </button>

      {description && (
        <span className="cx-profile-selector-hint">
          {description}
        </span>
      )}

      {open && createPortal(
        <div
          className="cx-profile-selector-backdrop"
          onClick={() => setOpen(false)}
        >
          <section
            className="cx-profile-selector-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={`Choose ${label}`}
            tabIndex={-1}
            onClick={(event) => event.stopPropagation()}
          >
            <header className="cx-profile-selector-header">
              <div>
                <strong>{label}</strong>
                <span>Select your preferred option.</span>
              </div>

              <button
                type="button"
                className="cx-profile-selector-close"
                onClick={() => setOpen(false)}
                aria-label="Close selector"
              >
                <X size={19} />
              </button>
            </header>

            <div className="cx-profile-selector-options">
              {options.map((option) => {
                const isSelected =
                  option.value === value

                return (
                  <button
                    type="button"
                    key={option.value}
                    className={`cx-profile-selector-option ${
                      isSelected ? 'selected' : ''
                    }`}
                    onClick={() =>
                      chooseOption(option.value)
                    }
                  >
                    {label === 'Profile Border' && (
                      <span
                        className="cx-profile-border-swatch"
                        data-border={option.value}
                        aria-hidden="true"
                      />
                    )}
                    <span className="cx-profile-selector-option-copy">
                      <strong>{option.label}</strong>

                      {option.description && (
                        <small>{option.description}</small>
                      )}
                    </span>

                    {isSelected && (
                      <Check size={19} />
                    )}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              className="cx-profile-selector-done"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </section>
        </div>,
        document.body
      )}
    </section>
  )
}
