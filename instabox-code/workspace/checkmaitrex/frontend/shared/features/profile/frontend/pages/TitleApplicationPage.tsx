
import { useState } from 'react'
import { ArrowLeft, Award, FileText, ShieldCheck, Upload, Check } from 'lucide-react'
import { useNavigate } from 'react-router-dom'
import '../styles/index.css'

type Category = 'FIDE' | 'FOA'

const fide = {
  Open: [
    ['GM', 'Grandmaster'],
    ['IM', 'International Master'],
    ['FM', 'FIDE Master'],
    ['CM', 'Candidate Master'],
  ],
  Women: [
    ['WGM', 'Woman Grandmaster'],
    ['WIM', 'Woman International Master'],
    ['WFM', 'Woman FIDE Master'],
    ['WCM', 'Woman Candidate Master'],
  ],
}

const foa = [
  ['AGM', 'Arena Grandmaster'],
  ['AIM', 'Arena International Master'],
  ['AFM', 'Arena FIDE Master'],
  ['ACM', 'Arena Candidate Master'],
]

export default function TitleApplicationPage() {
  const navigate = useNavigate()

  const [category, setCategory] = useState<Category>('FIDE')
  const [group, setGroup] = useState<'Open' | 'Women'>('Open')
  const [title, setTitle] = useState('GM')
  const [proof, setProof] = useState<File | null>(null)
  const [message, setMessage] = useState('')

  const options = category === 'FIDE' ? fide[group] : foa
  const selected = options.find(item => item[0] === title)

  const changeCategory = (value: Category) => {
    setCategory(value)
    setProof(null)
    setMessage('')
    setTitle(value === 'FIDE' ? (group === 'Open' ? 'GM' : 'WGM') : 'AGM')
  }

  const saveDraft = () => {
    if (!selected || !proof) {
      setMessage('Please select a title and upload its proof.')
      return
    }

    try {
      const storedApplications: unknown = JSON.parse(
        localStorage.getItem('cx-title-applications') || '[]'
      )
      const saved = Array.isArray(storedApplications)
        ? storedApplications
        : []

      saved.unshift({
        id: Date.now(),
        category,
        code: selected[0],
        name: selected[1],
        proofName: proof.name,
        status: 'Local Draft',
        date: new Date().toLocaleDateString(),
      })

      localStorage.setItem(
        'cx-title-applications',
        JSON.stringify(saved)
      )

      setProof(null)
      setMessage('Application draft saved on this device.')
    } catch {
      setMessage('Unable to save the application draft.')
    }
  }

  return (
    <div className="cx-title-page">
      <header className="cx-title-header">
        <button onClick={() => navigate('/profile/edit')}>
          <ArrowLeft size={20} />
        </button>
        <h1>Title Application</h1>
        <span />
      </header>

      <main className="cx-title-content">
        <section className="cx-title-intro">
          <div className="cx-title-icon">
            <Award size={26} />
          </div>
          <div>
            <small>CHECKMAÎTRÉX</small>
            <h2>Official Player Titles</h2>
            <p>Apply for your official chess title.</p>
          </div>
        </section>

        <span className="cx-title-section-label">Title Category</span>

        <div className="cx-title-tabs">
          {(['FIDE', 'FOA'] as Category[]).map(item => (
            <button
              key={item}
              className={category === item ? 'active' : ''}
              onClick={() => changeCategory(item)}
            >
              {item}
            </button>
          ))}
        </div>

        {category === 'FIDE' && (
          <section className="cx-title-field">
            <label>FIDE Title Group</label>
            <div className="cx-title-toggle">
              {(['Open', 'Women'] as const).map(item => (
                <button
                  key={item}
                  className={group === item ? 'active' : ''}
                  onClick={() => {
                    setGroup(item)
                    setTitle(item === 'Open' ? 'GM' : 'WGM')
                    setProof(null)
                    setMessage('')
                  }}
                >
                  {item}
                </button>
              ))}
            </div>
          </section>
        )}

        <section className="cx-title-field">
          <label>Select your title</label>
          <div className="cx-title-options">
            {options.map(item => (
              <button
                type="button"
                key={item[0]}
                className={`cx-title-option ${title === item[0] ? 'active' : ''}`}
                onClick={() => {
                  setTitle(item[0])
                  setProof(null)
                  setMessage('')
                }}
              >
                {title === item[0] && (
                  <span className="cx-title-option-check">
                    <Check size={12} />
                  </span>
                )}
                <span className="cx-title-option-code">{item[0]}</span>
                <span className="cx-title-option-name">{item[1]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="cx-title-source">
          <ShieldCheck size={20} />
          <div>
            <strong>
              {category === 'FIDE' ? 'FIDE' : 'World Chess / FOA'}
            </strong>
            <small>Issuing authority reference</small>
          </div>
        </section>

        <section className="cx-title-field">
          <label>Proof of Title</label>
          <label className="cx-title-upload">
            <Upload size={21} />
            <strong>
              {proof?.name || 'Upload certificate or official record'}
            </strong>
            <small>PDF, JPG or PNG · Maximum 10 MB</small>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={event => {
                const file = event.target.files?.[0] || null
                const allowedTypes = [
                  'application/pdf',
                  'image/jpeg',
                  'image/png',
                ]

                if (file && !allowedTypes.includes(file.type)) {
                  setProof(null)
                  setMessage('Please select a PDF, JPG, or PNG file.')
                } else if (file && file.size > 10 * 1024 * 1024) {
                  setProof(null)
                  setMessage('Maximum file size is 10 MB.')
                } else {
                  setProof(file)
                  setMessage('')
                }
                event.currentTarget.value = ''
              }}
            />
          </label>
        </section>

        <section className="cx-title-summary">
          <small>APPLICATION SUMMARY</small>
          <h3>{selected?.[0] || '—'}</h3>
          <strong>{selected?.[1] || 'No title selected'}</strong>
          <p>{category}</p>
          <p>Only approved titles will appear on your public profile.</p>
        </section>

        {message && <p className="cx-title-message">{message}</p>}

        <button className="cx-title-submit" onClick={saveDraft}>
          <FileText size={17} />
          Save Draft
        </button>

        <p className="cx-title-note">
          Frontend only. This saves a local draft and proof filename. No document is uploaded and no administrator receives it yet.
        </p>
      </main>
    </div>
  )
}
