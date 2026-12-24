
import { PanelIntro } from '../PanelIntro'

type AskPanelProps = {
  question: string
  setQuestion: (value: string) => void
  submitted: boolean
  setSubmitted: (value: boolean) => void
}

export function AskPanel({
  question,
  setQuestion,
  submitted,
  setSubmitted
}: AskPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="ACADEMY SUPPORT"
        title="Ask CCC-Team"
        description="Write a question about a lesson or chess concept."
      />
      <div className="learn-panel-card">
        <label className="learn-field-label">Your question</label>
        <textarea
          className="learn-notes-area"
          value={question}
          onChange={event => {
            setQuestion(event.target.value)
            setSubmitted(false)
          }}
          placeholder="What would you like to understand?"
        />
        <button
          className="learn-primary-btn"
          disabled={!question.trim()}
          onClick={() => setSubmitted(true)}
        >
          Submit Question
        </button>
        {submitted && (
          <p className="learn-inline-notice">
            Your sample question has been added to this preview. No message has been sent.
          </p>
        )}
      </div>
    </>
  )
}
