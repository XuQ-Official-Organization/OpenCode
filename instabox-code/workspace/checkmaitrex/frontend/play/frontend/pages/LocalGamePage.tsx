import ChessGame from '../components/ChessGame'

function LocalGamePage() {
  return (
    <ChessGame
      mode="local"
      title="Play · Two Players"
      backPath="/play"
      backLabel="Back to Play"
    />
  )
}

export default LocalGamePage
