import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import type { Color } from 'chess.js'
import ChessGame from '../components/ChessGame'

function ComputerGamePage() {
  const [params] = useSearchParams()

  const difficultyParam = Number(params.get('difficulty') ?? '2')
  const difficulty = (
    difficultyParam === 1 || difficultyParam === 3 ? difficultyParam : 2
  ) as 1 | 2 | 3

  const botName = params.get('bot') || 'Computer'
  const variant = params.get('variant') ?? 'Standard'
  const timeControlParam = params.get('time') ?? undefined

  const playerColor: Color = useMemo(() => {
    const side = params.get('color') ?? 'white'
    if (side === 'black') return 'b'
    if (side === 'random') return Math.random() < 0.5 ? 'w' : 'b'
    return 'w'
    // Resolved once on mount so "random" does not change between renders.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const variantNotice =
    variant !== 'Standard'
      ? `The "${variant}" variant rules are not implemented yet, so this game uses standard chess rules. Variant support will only be exposed once its rules are implemented and tested.`
      : undefined

  return (
    <ChessGame
      mode="computer"
      title={`Play vs ${botName}`}
      playerColor={playerColor}
      difficulty={difficulty}
      botName={botName}
      variantNotice={variantNotice}
      timeControlParam={timeControlParam}
      backPath="/play/computer"
      backLabel="Back to Computer"
    />
  )
}

export default ComputerGamePage
