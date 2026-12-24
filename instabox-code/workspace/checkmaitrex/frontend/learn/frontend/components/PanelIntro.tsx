type PanelIntroProps = {
  eyebrow: string
  title: string
  description: string
}

export function PanelIntro({ eyebrow, title, description }: PanelIntroProps) {
  return (
    <div className="learn-panel-intro">
      <span className="learn-eyebrow">{eyebrow}</span>
      <h2>{title}</h2>
      <p>{description}</p>
    </div>
  )
}
