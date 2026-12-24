import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import ChessGame from '../components/ChessGame'
import { gameFromPgn, validateFen } from '../../../shared/chess/engine'

function AnalysisPage() {
  const [params] = useSearchParams()

  const initialFen = useMemo(() => {
    const pgn = params.get('pgn')
    if (pgn) {
      try {
        return gameFromPgn(pgn).fen()
      } catch {
        return undefined
      }
    }
    const fen = params.get('fen')
    if (fen && validateFen(fen).valid) {
      return fen
    }
    return undefined
  }, [params])

  return (
    <ChessGame
      mode="analysis"
      title="Analysis Studio"
      initialFen={initialFen}
      backPath="/"
      backLabel="Back to Home"
    />
  )
}

export default AnalysisPage
