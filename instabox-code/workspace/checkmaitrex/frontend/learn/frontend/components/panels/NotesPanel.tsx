
import { PanelIntro } from '../PanelIntro'

type NotesPanelProps = {
  notes: string
  setNotes: (value: string) => void
}

export function NotesPanel({ notes, setNotes }: NotesPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="PERSONAL STUDY SPACE"
        title="My Chess Notes"
        description="Record important ideas, positions, and concepts from your lessons."
      />
      <textarea className="learn-notes-area" value={notes} onChange={event => setNotes(event.target.value)} placeholder="Write your chess notes here..." />
      <div className="learn-note-footer">
        <span>{notes.length} characters</span>
        <span>Local preview only</span>
      </div>
      <div className="learn-panel-card">
        <h3>Suggested note topics</h3>
        <p>Opening principles · Tactical patterns · Endgame rules · Game observations</p>
      </div>
    </>
  )
}
