import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  BookOpen,
  Camera,
  Check,
  ChevronRight,
  CircleUserRound,
  Crown,
  Flame,
  Gem,
  Lightbulb,
  Medal,
  Shield,
  Sparkles,
  Star,
  Swords,
  Target,
  Trophy,
  X,
  Zap,
  Eye,
} from 'lucide-react'

import { useNavigate } from 'react-router-dom'
import { alpha3 } from './ProfileSelectionPages'
import ProfileBorderSelector from '../components/ProfileBorderSelector'
import ProfileVisibilitySelector from '../components/ProfileVisibilitySelector'
import type {
  ProfileBorder,
  ProfileVisibility,
} from '../types/profileTypes'
import '../styles/index.css'

type ProfileData = {
  accountName: string
  username: string
  firstName: string
  lastName: string
  country: string
  location: string
  bio: string
  profilePhoto: string
 profileAvatar?: string
  flair: string
  borders: string
  coverPhoto: string
  chessIdentity: string
  personalMotto: string
  profileVisibility: string
}

const defaultProfile: ProfileData = {
  accountName: 'Player Name',
  username: '@playername',
  firstName: 'Player',
  lastName: 'Name',
  country: 'Philippines',
  location: 'Philippines',
  bio: 'Add your bio here.',
  profilePhoto: '',
  flair: '',
  borders: 'Default Gold',
  coverPhoto: '',
  chessIdentity: '',
  personalMotto: '',
  profileVisibility: 'Public',
}

const flairIcons: Record<string, typeof Sparkles> = {
  'tactical-mind': Target,
  'puzzle-master': Lightbulb,
  'opening-expert': BookOpen,
  'endgame-specialist': Crown,
  'ccc-supporter': Shield,
  'chess-warrior': Swords,
  'streak-master': Flame,
  champion: Trophy,
  'master-player': Medal,
  'elite-player': Gem,
  'rapid-thinker': Zap,
  'star-player': Star,
}

const avatarSymbols: Record<
  string,
  {
    symbol: string
    background: string
    color: string
  }
> = {
  'ccc-knight': {
    symbol: '♞',
    background: '#332713',
    color: '#ffe4a0',
  },
  'ccc-king': {
    symbol: '♛',
    background: '#171717',
    color: '#f4d27d',
  },
  'ccc-shield': {
    symbol: '⬡',
    background: '#292929',
    color: '#f3d68b',
  },
  'ccc-champion': {
    symbol: '♜',
    background: '#352711',
    color: '#ffe5a3',
  },
  'minimal-star': {
    symbol: '★',
    background: '#20202a',
    color: '#eeeaff',
  },
  'minimal-gem': {
    symbol: '◆',
    background: '#142a35',
    color: '#a9efff',
  },
  'minimal-spark': {
    symbol: '✦',
    background: '#30231c',
    color: '#ffd6b4',
  },
  'minimal-circle': {
    symbol: '●',
    background: '#252525',
    color: '#e6e6e6',
  },
  'nature-leaf': {
    symbol: '❧',
    background: '#152c20',
    color: '#c0f1c9',
  },
  'nature-mountain': {
    symbol: '▲',
    background: '#202b36',
    color: '#d5e8f5',
  },
  'animal-paw': {
    symbol: '✥',
    background: '#33261b',
    color: '#f4d5ae',
  },
  'gaming-controller': {
    symbol: '⌘',
    background: '#211b38',
    color: '#d9caff',
  },
  'gaming-flame': {
    symbol: '♨',
    background: '#351a18',
    color: '#ffc1a4',
  },
  'gaming-energy': {
    symbol: 'ϟ',
    background: '#282516',
    color: '#fff0a6',
  },
  'abstract-target': {
    symbol: '◎',
    background: '#1b2931',
    color: '#b9f2f5',
  },
  'abstract-user': {
    symbol: '◉',
    background: '#29212d',
    color: '#f0d5ef',
  },
}

function avatarIdToImage(avatarId: string) {
  const avatar = avatarSymbols[avatarId]

  if (!avatar) return ''

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
      <defs>
        <linearGradient id="avatar-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="${avatar.background}"/>
          <stop offset="100%" stop-color="#080808"/>
        </linearGradient>
      </defs>
      <circle cx="256" cy="256" r="256" fill="url(#avatar-bg)"/>
      <circle cx="256" cy="256" r="220" fill="none" stroke="${avatar.color}" stroke-opacity=".35" stroke-width="5"/>
      <text x="256" y="310" text-anchor="middle" font-size="220" fill="${avatar.color}" font-family="serif">${avatar.symbol}</text>
    </svg>
  `

  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`
}

const PROFILE_EDIT_DRAFT_KEY = 'cx-profile-edit-draft'
const MAX_IMAGE_FILE_BYTES = 8 * 1024 * 1024
const SUPPORTED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp']

function safeStorageGet(storage: Storage, key: string): string | null {
  try {
    return storage.getItem(key)
  } catch {
    return null
  }
}

function readTimestamp(key: string): number {
  try {
    const value = Number(window.localStorage.getItem(key) || 0)
    return Number.isFinite(value) && value > 0 ? value : 0
  } catch {
    return 0
  }
}

function readProfile(): ProfileData {
  try {
    const saved = safeStorageGet(localStorage, 'cx-profile-preview')
    if (!saved) return defaultProfile

    const parsed: unknown = JSON.parse(saved)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return defaultProfile
    }

    const candidate = parsed as Partial<ProfileData>
    const stringKeys: (keyof ProfileData)[] = [
      'accountName', 'username', 'firstName', 'lastName', 'country',
      'location', 'bio', 'profilePhoto', 'profileAvatar', 'flair', 'borders', 'coverPhoto',
      'chessIdentity', 'personalMotto', 'profileVisibility',
    ]

    const safeValues = Object.fromEntries(
      stringKeys.map((key) => [
        key,
        typeof candidate[key] === 'string' ? candidate[key] : defaultProfile[key],
      ])
    ) as Partial<ProfileData>

    return { ...defaultProfile, ...safeValues }
  } catch {
    return defaultProfile
  }
}

function readProfileDraft(): Partial<ProfileData> {
  try {
    const saved = sessionStorage.getItem(PROFILE_EDIT_DRAFT_KEY)
    if (!saved) return {}

    const parsed: unknown = JSON.parse(saved)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {}
    }

    const candidate = parsed as Record<string, unknown>
    const allowedKeys: (keyof ProfileData)[] = [
      'accountName', 'username', 'firstName', 'lastName', 'country',
      'location', 'bio', 'profilePhoto', 'profileAvatar', 'flair', 'borders', 'coverPhoto',
      'chessIdentity', 'personalMotto', 'profileVisibility',
    ]

    return Object.fromEntries(
      allowedKeys
        .filter((key) => typeof candidate[key] === 'string')
        .map((key) => [key, candidate[key]])
    ) as Partial<ProfileData>
  } catch {
    return {}
  }
}

function PageHeader({ title }: { title: string }) {
  const navigate = useNavigate()

  return (
    <header className="cx-profile-page-header">
      <button
        type="button"
        className="cx-profile-back"
        onClick={() => navigate('/profile')}
        aria-label="Back to profile"
      >
        <ArrowLeft size={20} />
      </button>

      <h1>{title}</h1>
      <span className="cx-profile-header-spacer" />
    </header>
  )
}

export default function EditProfilePage() {
  const navigate = useNavigate()

  const normalizeProfile = (
    profile: ProfileData
  ): ProfileData => ({
    ...defaultProfile,
    ...profile,
    country:
      profile.country === 'Philippines'
        ? 'PH'
        : profile.country,
    borders: profile.borders || 'Default Gold',
    chessIdentity: profile.chessIdentity || '',
    personalMotto: profile.personalMotto || '',
    profileVisibility: ['Public', 'Friends Only', 'Private'].includes(
      profile.profileVisibility
    )
      ? profile.profileVisibility
      : 'Public',
  })

  const [original] = useState<ProfileData>(() =>
    normalizeProfile(readProfile())
  )

  const [form, setForm] = useState<ProfileData>(() => {
    const profile = normalizeProfile({
      ...readProfile(),
      ...readProfileDraft(),
    })

    try {
      const stagedAvatar = localStorage.getItem('cx-profile-avatar')
      const stagedFlair = localStorage.getItem('cx-profile-flair')
      const stagedCountry = localStorage.getItem('cx-profile-country')
      const stagedCover = localStorage.getItem('cx-profile-cover')

      return {
        ...profile,
        flair: stagedFlair ?? profile.flair,
        country: stagedCountry ?? profile.country,
        profilePhoto: stagedAvatar !== null
          ? avatarIdToImage(stagedAvatar)
          : profile.profilePhoto,
        coverPhoto: stagedCover ?? profile.coverPhoto,
      }
    } catch {
      // Keep the saved profile editable when browser storage is blocked.
      return profile
    }
  })

  const [preview, setPreview] = useState(false)

const [privacy, setPrivacy] =
  useState<ProfileVisibility>(
    form.profileVisibility as ProfileVisibility
  )



  useEffect(() => {
    if (!preview) return

    const previousFocus = document.activeElement as HTMLElement | null
    const dialog = document.querySelector<HTMLElement>('.cx-profile-preview-modal')
    if (!dialog) return

    const focusableSelector =
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [href], [tabindex]:not([tabindex="-1"])'
    const getFocusable = () =>
      Array.from(dialog.querySelectorAll<HTMLElement>(focusableSelector))
        .filter((element) => element.getAttribute('aria-hidden') !== 'true')

    if (!dialog.hasAttribute('tabindex')) dialog.setAttribute('tabindex', '-1')
    ;(getFocusable()[0] || dialog).focus()

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        setPreview(false)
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
  }, [preview])

  const usernameChangedAt = readTimestamp('cx-username-changed-at')
  const countryChangedAt = readTimestamp('cx-country-changed-at')

  const cooldown = 90 * 24 * 60 * 60 * 1000
  const now = Date.now()

  const usernameLocked =
    usernameChangedAt > 0 &&
    now < usernameChangedAt + cooldown

  const countryLocked =
    countryChangedAt > 0 &&
    now < countryChangedAt + cooldown

  const getRemainingDays = (timestamp: number) =>
    Math.max(
      0,
      Math.ceil(
        (timestamp + cooldown - now) /
          (24 * 60 * 60 * 1000)
      )
    )

  const countryName = (code: string) => {
    if (code.length !== 2) return code

    try {
      return (
        new Intl.DisplayNames(['en'], {
          type: 'region',
        }).of(code) || code
      )
    } catch {
      return code
    }
  }

  const countryFlag = (code: string) => {
        if (!/^[A-Za-z]{2}$/.test(code)) return ''

    return String.fromCodePoint(
      ...code.toUpperCase().split('').map(
        (letter) => 127397 + letter.charCodeAt(0)
      )
    )
  }

  const countryAlpha3 = (code: string) => {
    const normalizedCode = code.toUpperCase()
    return alpha3[normalizedCode] || normalizedCode
  }

  const update = (
    key: keyof ProfileData,
    value: string
  ) => {
    setForm((current) => ({
      ...current,
      [key]: value,
    }))
  }

const hasChanges =
  (Object.keys(form) as (keyof ProfileData)[]).some(
    (key) => form[key] !== original[key]
  ) ||
  privacy !== (original.profileVisibility as ProfileVisibility)

  useEffect(() => {
    if (!hasChanges) {
      try {
        sessionStorage.removeItem(PROFILE_EDIT_DRAFT_KEY)
      } catch {
        // Session storage may be disabled by the browser.
      }
      return
    }

    try {
      sessionStorage.setItem(
        PROFILE_EDIT_DRAFT_KEY,
        JSON.stringify({
          ...form,
          profileVisibility: privacy,
        })
      )
    } catch {
      // Keep editing available if browser session storage is full.
    }
  }, [form, privacy, hasChanges])

  const readImageUpload = (
    file: File | undefined,
    field: 'profilePhoto' | 'coverPhoto'
  ) => {
    if (!file) return
    if (!SUPPORTED_IMAGE_TYPES.includes(file.type)) {
      alert('Please select a JPG, PNG, or WEBP image.')
      return
    }
    if (file.size > MAX_IMAGE_FILE_BYTES) {
      alert('Please choose an image smaller than 8 MB.')
      return
    }

    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result !== 'string' || !reader.result.startsWith('data:image/')) {
        alert('Unable to read this image. Please try another file.')
        return
      }

      const image = new Image()
      image.onload = () => {
        const outputWidth = field === 'profilePhoto' ? 512 : 1200
        const outputHeight = field === 'profilePhoto' ? 512 : 400
        const targetRatio = outputWidth / outputHeight
        const sourceRatio = image.naturalWidth / image.naturalHeight
        let sourceWidth = image.naturalWidth
        let sourceHeight = image.naturalHeight

        if (sourceRatio > targetRatio) sourceWidth = image.naturalHeight * targetRatio
        else sourceHeight = image.naturalWidth / targetRatio

        const sourceX = (image.naturalWidth - sourceWidth) / 2
        const sourceY = (image.naturalHeight - sourceHeight) / 2
        const canvas = document.createElement('canvas')
        canvas.width = outputWidth
        canvas.height = outputHeight
        const context = canvas.getContext('2d')

        if (!context) {
          alert('Unable to prepare this image. Please try again.')
          return
        }

        try {
          context.drawImage(image, sourceX, sourceY, sourceWidth, sourceHeight, 0, 0, outputWidth, outputHeight)
          update(field, canvas.toDataURL('image/jpeg', 0.9))
        } catch {
          alert('Unable to process this image. Please choose another file.')
        }
      }
      image.onerror = () => alert('Unable to load this image. Please choose another file.')
      image.src = reader.result
    }
    reader.onerror = () => alert('Unable to open this image. Please try another file.')

    try {
      reader.readAsDataURL(file)
    } catch {
      alert('Unable to open this image. Please try another file.')
    }
  }

  const photoChange = (file?: File) => readImageUpload(file, 'profilePhoto')
  const coverChange = (file?: File) => readImageUpload(file, 'coverPhoto')

  const removePhoto = () => {
    update('profilePhoto', '')
    update('profileAvatar', '')
  }

  const removeCover = () => {
    update('coverPhoto', '')
  }

  const save = () => {
    if (!hasChanges) return

    const username = form.username.trim()
    const firstName = form.firstName.trim()
    const lastName = form.lastName.trim()
    const bio = form.bio.slice(0, 20)
    const chessIdentity = form.chessIdentity.trim()
    const personalMotto = form.personalMotto.trim()

    if (!username) {
      alert('Please enter a username before saving.')
      return
    }

    if (username.length > 15) {
      alert('Username must not exceed 15 characters.')
      return
    }

    if (/\s/.test(username)) {
      alert('Username cannot contain spaces.')
      return
    }

    if (
      firstName.length > 10 ||
      lastName.length > 10
    ) {
      alert(
        'First Name and Last Name have a 10-character limit.'
      )
      return
    }

    if (bio.length > 20) {
      alert('Bio must not exceed 20 characters.')
      return
    }

    if (
      usernameLocked &&
      username !== original.username
    ) {
      alert(
        `Username can be changed again in ${getRemainingDays(
          usernameChangedAt
        )} days.`
      )
      return
    }

    if (
      countryLocked &&
      form.country !== original.country
    ) {
      alert(
        `Country can be changed again in ${getRemainingDays(
          countryChangedAt
        )} days.`
      )
      return
    }

    try {
      const stagedAvatar = safeStorageGet(localStorage, 'cx-profile-avatar')
      const nextProfile = {
      ...form,
      profileAvatar:
        stagedAvatar !== null && form.profilePhoto === avatarIdToImage(stagedAvatar)
          ? stagedAvatar
          : stagedAvatar === null && form.profilePhoto === original.profilePhoto
            ? original.profileAvatar || ''
            : '',
      username,
      firstName,
      lastName,
      bio,
      chessIdentity,
      personalMotto,
      accountName:
        `${firstName} ${lastName}`.trim() || username,
      borders: form.borders || 'Default Gold',
      profileVisibility: privacy,
        }

      const storageKeys = [
        'cx-profile-preview',
        'cx-username-changed-at',
        'cx-country-changed-at',
        'cx-profile-flair',
        'cx-profile-country',
        'cx-profile-avatar',
        'cx-profile-cover',
      ]
      const previousValues = new Map(
        storageKeys.map((key) => [key, safeStorageGet(localStorage, key)])
      )
      const previousDraft = safeStorageGet(sessionStorage, PROFILE_EDIT_DRAFT_KEY)

      try {
        localStorage.setItem('cx-profile-preview', JSON.stringify(nextProfile))
        if (username !== original.username) {
          localStorage.setItem('cx-username-changed-at', String(Date.now()))
        }
        if (form.country !== original.country) {
          localStorage.setItem('cx-country-changed-at', String(Date.now()))
        }
        localStorage.removeItem('cx-profile-flair')
        localStorage.removeItem('cx-profile-country')
        localStorage.removeItem('cx-profile-avatar')
        localStorage.removeItem('cx-profile-cover')
        sessionStorage.removeItem(PROFILE_EDIT_DRAFT_KEY)
      } catch (storageError) {
        // Roll back any partial write so the visible failure never hides a partial save.
        for (const [key, value] of previousValues) {
          try {
            if (value === null) localStorage.removeItem(key)
            else localStorage.setItem(key, value)
          } catch {
            // Best-effort rollback when the browser has blocked storage writes.
          }
        }
        try {
          if (previousDraft === null) sessionStorage.removeItem(PROFILE_EDIT_DRAFT_KEY)
          else sessionStorage.setItem(PROFILE_EDIT_DRAFT_KEY, previousDraft)
        } catch {
          // Draft restoration is best-effort only.
        }
        throw storageError
      }

      navigate('/profile')

      requestAnimationFrame(() => {
        window.scrollTo({
          top: 0,
          left: 0,
          behavior: 'auto',
        })
      })
    } catch {
      alert(
        'Unable to save your profile. Your changes may exceed the available browser storage.'
      )
    }
  }

  const resetToDefaults = () => {
    if (!window.confirm('Reset all editable profile fields to their default values?')) return
    setForm(normalizeProfile(defaultProfile))
    setPrivacy('Public')
  }

  const cancel = () => {
    if (hasChanges && !window.confirm('Discard your unsaved profile changes?')) return
    try {
      localStorage.removeItem('cx-profile-flair')
      localStorage.removeItem('cx-profile-country')
      localStorage.removeItem('cx-profile-avatar')
      localStorage.removeItem('cx-profile-cover')
      sessionStorage.removeItem(PROFILE_EDIT_DRAFT_KEY)
    } catch {
      // Cancel and navigation must remain available when storage is blocked.
    }

    navigate('/profile')
  }

  const displayCountry = countryName(form.country)
  const displayFlag = countryFlag(form.country)
  const displayAlpha3 = countryAlpha3(form.country)
  const SelectedFlairIcon = flairIcons[form.flair]

  return (
    <div className="cx-profile-subpage">
      <PageHeader title="Edit Profile" />

      <main className="cx-profile-edit-content">
        <div className={`cx-profile-edit-status ${hasChanges ? 'is-dirty' : 'is-clean'}`} role="status" aria-live="polite">
          <span className="cx-profile-edit-status-dot" />
          {hasChanges ? 'You have unsaved changes' : 'All changes saved'}
        </div>
        <section className="cx-edit-profile-row">
          <label>Profile Picture</label>

          <div className="cx-edit-picture-control">
            <div
              className="cx-edit-picture-preview"
              data-border={form.borders || 'Default Gold'}
            >
              {form.profilePhoto ? (
                <img
                  src={form.profilePhoto}
                  alt="Profile preview"
                />
              ) : (
                <CircleUserRound size={46} />
              )}
            </div>

            <button
              type="button"
              className="cx-profile-upload-button"
              onClick={() =>
                navigate('/profile/select-avatar')
              }
            >
              <Sparkles size={16} />
              Choose Avatar
            </button>

            <label className="cx-profile-upload-button">
              <Camera size={16} />
              Upload Photo
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(event) => {
                  photoChange(event.target.files?.[0])
                  event.currentTarget.value = ''
                }}
              />
            </label>

                        {form.profilePhoto && (
              <button
                type="button"
                className="cx-profile-upload-button cx-remove-photo-button"
                onClick={removePhoto}
              >
                <X size={16} />
                Remove Photo
              </button>
            )}
          </div>

        </section>

        <button
          type="button"
          className="cx-edit-profile-row cx-edit-select-row"
          onClick={() => navigate('/profile/select-flair')}
        >
          <span className="cx-edit-row-label">Flair</span>

          <span className="cx-edit-row-value">
            {form.flair && SelectedFlairIcon ? (
              <SelectedFlairIcon
                className="cx-edit-selected-flair-icon"
                size={20}
                aria-label="Selected flair"
              />
            ) : form.flair ? (
              <Sparkles
                className="cx-edit-selected-flair-icon"
                size={20}
                aria-label="Selected flair"
              />
            ) : (
              <>
                Choose Flair
                <ChevronRight size={17} />
              </>
            )}
          </span>
        </button>

        <button
          type="button"
          className="cx-edit-profile-row cx-edit-select-row"
          onClick={() => navigate('/profile/select-cover')}
        >
          <span className="cx-edit-row-label">
            Cover Photo
          </span>

          <span className="cx-edit-row-value">
            {form.coverPhoto
              ? 'Change Cover'
              : 'Choose Cover'}
            <ChevronRight size={17} />
          </span>
        </button>
        <div className="cx-profile-upload-actions">
          <label className="cx-profile-upload-button">
            <Camera size={16} />
            Upload Custom Cover
            
            <input
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(event) => {
                coverChange(event.target.files?.[0])
                event.currentTarget.value = ''
              }}
            />
          </label>

          {form.coverPhoto && (
            <button
              type="button"
              className="cx-profile-upload-button cx-remove-photo-button"
              onClick={removeCover}
            >
              <X size={16} />
              Remove Cover
            </button>
          )}
        </div>

        <span className="cx-edit-field-hint">
          Cover photos use a wide 3:1 layout.
        </span>
        <section className="cx-edit-profile-row cx-edit-bio-row">
          <label htmlFor="profile-bio">Bio</label>

          <textarea
            id="profile-bio"
            rows={1}
            maxLength={20}
            value={form.bio}
            onChange={(event) =>
              update(
                'bio',
                event.target.value.slice(0, 20)
              )
            }
            placeholder="Tell others about yourself..."
          />

          <span className="cx-edit-field-hint">
            {form.bio.length}/20 characters
          </span>
        </section>

        <section className="cx-edit-profile-row">
          <label htmlFor="profile-username">Username</label>

          <input
            id="profile-username"
            value={form.username}
            maxLength={15}
            disabled={usernameLocked}
            onChange={(event) =>
              update(
                'username',
                event.target.value
                  .replace(/\s/g, '')
                  .slice(0, 15)
              )
            }
          />

          <span className="cx-edit-field-hint">
            {usernameLocked
              ? `Locked · Available again in ${getRemainingDays(
                  usernameChangedAt
                )} days`
              : 'Maximum 15 characters · No spaces'}
          </span>
        </section>

        <section className="cx-edit-profile-row">
          <label htmlFor="profile-firstName">
            First Name
          </label>

          <input
            id="profile-firstName"
            value={form.firstName}
            maxLength={10}
            onChange={(event) =>
              update(
                'firstName',
                event.target.value.slice(0, 10)
              )
            }
          />

          <span className="cx-edit-field-hint">
            {form.firstName.length}/10 characters
          </span>
        </section>

        <section className="cx-edit-profile-row">
          <label htmlFor="profile-lastName">
            Last Name
          </label>

          <input
            id="profile-lastName"
            value={form.lastName}
            maxLength={10}
            onChange={(event) =>
              update(
                'lastName',
                event.target.value.slice(0, 10)
              )
            }
          />

          <span className="cx-edit-field-hint">
            {form.lastName.length}/10 characters
          </span>
        </section>
        <button
          type="button"
          className="cx-edit-profile-row cx-edit-select-row cx-edit-title-row"
          onClick={() => navigate('/profile/title-application')}
        >
          <span className="cx-edit-row-label cx-edit-title-label">
            <span className="cx-edit-title-icon"><Medal size={17} /></span>
            <span>Title</span>
          </span>

          <span className="cx-edit-row-value">
            <span>Chess Title Application</span>
            <ChevronRight size={17} />
          </span>

          <span className="cx-edit-field-hint">
            Add an officially awarded chess title to your player profile.
          </span>
        </button>

        <button
          type="button"
          className="cx-edit-profile-row cx-edit-select-row"
          disabled={countryLocked}
          onClick={() =>
            navigate('/profile/select-country')
          }
        >
          <span className="cx-edit-row-label">
            Country
          </span>

          <span className="cx-edit-country-value">
            <span>{displayCountry}</span>
            <small>{displayAlpha3}</small>
            <strong>{displayFlag}</strong>
            {!countryLocked && <ChevronRight size={17} />}
          </span>

          {countryLocked && (
            <span className="cx-edit-field-hint">
              Locked · Available again in{' '}
              {getRemainingDays(countryChangedAt)} days
            </span>
          )}
        </button>

        <section className="cx-edit-profile-row">
          <label htmlFor="profile-location">
            Location
          </label>

          <input
            id="profile-location"
            value={form.location}
            onChange={(event) =>
              update('location', event.target.value)
            }
            placeholder="City or region"
          />
        </section>

<section className="cx-edit-profile-player-details">
  <div className="cx-edit-profile-section-heading">
    <h2>Player Details</h2>
    <p>Optional details shown at the bottom of your profile.</p>
  </div>

  <section className="cx-edit-profile-row">
    <label htmlFor="profile-chess-identity">
      Chess Identity
    </label>

    <input
      id="profile-chess-identity"
      value={form.chessIdentity}
      maxLength={30}
      onChange={(event) =>
        update(
          'chessIdentity',
          event.target.value.slice(0, 30)
        )
      }
      placeholder="e.g. Strategic Thinker"
    />

    <span className="cx-edit-field-hint">
      {form.chessIdentity.length}/30 characters
    </span>
  </section>

  <section className="cx-edit-profile-row">
    <label htmlFor="profile-personal-motto">
      Personal Motto
    </label>

    <input
      id="profile-personal-motto"
      value={form.personalMotto}
      maxLength={60}
      onChange={(event) =>
        update(
          'personalMotto',
          event.target.value.slice(0, 60)
        )
      }
      placeholder="Your personal motto"
    />

    <span className="cx-edit-field-hint">
      {form.personalMotto.length}/60 characters
    </span>
  </section>
</section>
        
        <ProfileBorderSelector
          value={form.borders as ProfileBorder}
          onChange={(value) => update('borders', value)}
        />

        <ProfileVisibilitySelector
          value={privacy}
          onChange={setPrivacy}
        />

        <div className="cx-profile-edit-actions">
          <button
            type="button"
            className="cx-profile-secondary-button"
            onClick={() => setPreview(true)}
          >
            <Eye size={16} />
            Preview Profile
          </button>

          <button
            type="button"
            className="cx-profile-primary-button"
            onClick={save}
            disabled={!hasChanges}
          >
            <Check size={16} />
            Save Changes
          </button>
          <button
            type="button"
            className="cx-profile-secondary-button cx-profile-reset-button"
            onClick={resetToDefaults}
          >
            Reset to Default
          </button>
        </div>

        <button
          className="cx-profile-cancel-button"
          type="button"
          onClick={cancel}
        >
          Cancel
        </button>

        {!hasChanges && (
          <p className="cx-edit-field-hint cx-edit-no-changes">
            No changes to save.
          </p>
        )}
      </main>



      {preview && (
        <div
          className="cx-profile-modal-backdrop"
          onClick={() => setPreview(false)}
        >
          <section
            className="cx-profile-preview-modal cx-profile-live-preview"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className="cx-profile-modal-close"
              type="button"
              onClick={() => setPreview(false)}
              aria-label="Close preview"
            >
              <X size={19} />
            </button>

            <span className="cx-profile-preview-label">
              PROFILE PREVIEW
            </span>

            <div
              className="cx-profile-preview-cover"
              style={
                form.coverPhoto
                  ? {
                      backgroundImage: `url("${form.coverPhoto}")`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    }
                  : undefined
              }
            />

            <div className="cx-profile-preview-identity">
              <div
                className="cx-edit-picture-preview"
                data-border={form.borders || 'Default Gold'}
              >
                {form.profilePhoto ? (
                  <img
                    src={form.profilePhoto}
                    alt="Profile"
                  />
                ) : (
                  <CircleUserRound size={42} />
                )}
              </div>

              <div>
                <h2>
                  {`${form.firstName} ${form.lastName}`.trim() ||
                    'Player Name'}
                </h2>

                <p>{form.username || '@username'}</p>
              </div>
            </div>

            {form.flair && (
              <div className="cx-profile-preview-flair">
                {SelectedFlairIcon ? (
                  <SelectedFlairIcon size={19} />
                ) : (
                  <Sparkles size={19} />
                )}
              </div>
            )}

            <p className="cx-profile-preview-bio">
              {form.bio || 'No bio added yet.'}
            </p>

<div className="cx-profile-preview-player-details">
  <div>
    <span>Chess Identity</span>
    <strong>
      {form.chessIdentity.trim() || 'Not set yet'}
    </strong>
  </div>

  <div>
    <span>Personal Motto</span>
    <strong>
      {form.personalMotto.trim() || 'Not set yet'}
    </strong>
  </div>
</div>
            
            <div className="cx-profile-preview-information">
              <div>
                <span>Country</span>
                <strong>
                  {displayFlag} {displayCountry}
                </strong>
              </div>

              <div>
                <span>Location</span>
                <strong>
                  {form.location || 'Not specified'}
                </strong>
              </div>

              <div>
                <span>Borders</span>
                <strong>{form.borders}</strong>
              </div>
            </div>

            <p className="cx-profile-preview-visibility">
              Profile Visibility: {privacy}
            </p>

            <button
              type="button"
              className="cx-profile-primary-button"
              onClick={() => setPreview(false)}
            >
              Close Preview
            </button>
          </section>
        </div>
      )}
    </div>
  )
}
