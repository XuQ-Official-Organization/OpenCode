
import { PanelIntro } from '../PanelIntro'

type QuizPanelProps = {
  quizAnswer: string
  setQuizAnswer: (value: string) => void
  quizChecked: boolean
  setQuizChecked: (value: boolean) => void
}

const answers = [
  'Develop your pieces toward useful squares',
  'Move the same piece repeatedly without reason',
  'Keep your king in the center forever'
]

export function QuizPanel({
  quizAnswer,
  setQuizAnswer,
  quizChecked,
  setQuizChecked
}: QuizPanelProps) {
  return (
    <>
      <PanelIntro
        eyebrow="KNOWLEDGE CHECK"
        title="Lesson Knowledge Check"
        description="Sample question to demonstrate the quiz interface."
      />
      <div className="learn-panel-card">
        <span className="learn-gold-label">QUESTION 01 · OPENING PRINCIPLES</span>
        <h3>What is one important goal during the opening?</h3>
        {answers.map(answer => (
          <button
            key={answer}
            className={`learn-answer-option ${quizAnswer === answer ? 'selected' : ''}`}
            onClick={() => {
              setQuizAnswer(answer)
              setQuizChecked(false)
            }}
          >
            {answer}
          </button>
        ))}
        <button
          className="learn-primary-btn"
          disabled={!quizAnswer}
          onClick={() => setQuizChecked(true)}
        >
          Check Answer
        </button>
        {quizChecked && (
          <p className={quizAnswer.startsWith('Develop') ? 'learn-correct' : 'learn-incorrect'}>
            {quizAnswer.startsWith('Develop')
              ? 'Correct. Piece development is a key opening principle.'
              : 'Not quite. Review the opening principles lesson and try again.'}
          </p>
        )}
      </div>
    </>
  )
}
