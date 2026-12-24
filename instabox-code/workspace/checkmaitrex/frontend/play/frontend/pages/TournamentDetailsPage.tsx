
import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Trophy,
  Users,
  Clock3,
  CalendarDays,
  Bookmark,
  Check,
} from 'lucide-react'

import {
  tournaments,
  getSavedTournamentIds,
  getRegisteredTournamentIds,
  toggleSavedTournament,
  registerForTournament,
  withdrawFromTournament,
} from '../data/tournaments'

import '../styles/TournamentDetailsPage.css'

type DetailTab =
  | 'Overview'
  | 'Participants'
  | 'Standings'
  | 'Pairings'
  | 'Games'
  | 'Rules'

function TournamentDetailsPage() {
  const navigate = useNavigate()
  const { tournamentId } = useParams()

  const tournament = tournaments.find(
    (item) => item.id === Number(tournamentId),
  )

  const [savedIds, setSavedIds] = useState(
    getSavedTournamentIds,
  )

  const [registeredIds, setRegisteredIds] = useState(
    getRegisteredTournamentIds,
  )

  const [activeSection, setActiveSection] =
    useState<DetailTab>('Overview')

  if (!tournament) {
    return (
      <main className="cx-tournament-details-page">
        <button
          type="button"
          className="cx-tournament-detail-back"
          onClick={() => navigate('/play/tournaments')}
        >
          <ArrowLeft size={19} />
          Back to Tournaments
        </button>

        <div className="cx-tournament-detail-empty">
          <Trophy size={32} />
          <h1>Tournament Not Found</h1>
          <p>This tournament may no longer be available.</p>
        </div>
      </main>
    )
  }

  const isSaved = savedIds.includes(tournament.id)
  const isRegistered = registeredIds.includes(tournament.id)

  const registrationClosed =
    new Date() >= new Date(tournament.registrationDeadline)

  const isFull = tournament.players >= tournament.capacity

  const handleRegistration = () => {
    if (isRegistered) {
      setRegisteredIds(
        withdrawFromTournament(tournament.id),
      )
      return
    }

    const result = registerForTournament(tournament.id)

    if (result.success) {
      setRegisteredIds(result.ids)
    }
  }

  const handleSave = () => {
    setSavedIds(toggleSavedTournament(tournament.id))
  }

  const tabs: DetailTab[] = [
    'Overview',
    'Participants',
    'Standings',
    'Pairings',
    'Games',
    'Rules',
  ]

  return (
    <main className="cx-tournament-details-page">
      <header className="cx-tournament-detail-topbar">
        <button
          type="button"
          className="cx-tournament-detail-back"
          onClick={() => navigate('/play/tournaments')}
          aria-label="Back to tournaments"
        >
          <ArrowLeft size={20} />
        </button>

        <h1>Tournament Details</h1>

        <button
          type="button"
          className={`cx-tournament-detail-save ${
            isSaved ? 'saved' : ''
          }`}
          onClick={handleSave}
          aria-label="Save tournament"
          aria-pressed={isSaved}
        >
          <Bookmark size={19} />
        </button>
      </header>

      <div className="cx-tournament-detail-content">
        <section className="cx-tournament-detail-hero">
          <div className="cx-tournament-detail-hero-icon">
            <Trophy size={30} />
          </div>

          <span
            className={`cx-tournament-status ${tournament.status.toLowerCase()}`}
          >
            {tournament.status}
          </span>

          <h2>{tournament.name}</h2>

          <p>{tournament.description}</p>

          <span className="cx-tournament-detail-organizer">
            Organized by {tournament.organizer}
          </span>
        </section>

        <section className="cx-tournament-detail-summary">
          <div>
            <Clock3 size={17} />
            <span>
              <small>TIME CONTROL</small>
              <strong>{tournament.timeControl}</strong>
            </span>
          </div>

          <div>
            <Trophy size={17} />
            <span>
              <small>FORMAT</small>
              <strong>{tournament.format}</strong>
            </span>
          </div>

          <div>
            <Users size={17} />
            <span>
              <small>PARTICIPANTS</small>
              <strong>
                {tournament.players + (isRegistered ? 1 : 0)}
                {' / '}
                {tournament.capacity}
              </strong>
            </span>
          </div>

          <div>
            <CalendarDays size={17} />
            <span>
              <small>START DATE</small>
              <strong>
                {new Date(tournament.startAt).toLocaleString([], {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </strong>
            </span>
          </div>
        </section>

        <nav
          className="cx-tournament-detail-tabs"
          aria-label="Tournament information"
        >
          {tabs.map((tab) => (
            <button
              type="button"
              key={tab}
              className={activeSection === tab ? 'active' : ''}
              onClick={() => setActiveSection(tab)}
            >
              {tab}
            </button>
          ))}
        </nav>

        <section className="cx-tournament-detail-section">
          {activeSection === 'Overview' && (
            <>
              <h3>Tournament Overview</h3>

              <div className="cx-tournament-detail-data">
                <div>
                  <span>Format</span>
                  <strong>{tournament.format}</strong>
                </div>

                <div>
                  <span>Category</span>
                  <strong>{tournament.category}</strong>
                </div>

                <div>
                  <span>Variant</span>
                  <strong>{tournament.variant}</strong>
                </div>

                <div>
                  <span>Game Mode</span>
                  <strong>{tournament.mode}</strong>
                </div>

                <div>
                  <span>Rating Requirement</span>
                  <strong>
                    {tournament.minRating}–{tournament.maxRating}
                  </strong>
                </div>

                <div>
                  <span>Rounds</span>
                  <strong>{tournament.rounds}</strong>
                </div>

                <div>
                  <span>Prize / Rewards</span>
                  <strong>{tournament.prize}</strong>
                </div>

                <div>
                  <span>Registration Deadline</span>
                  <strong>
                    {new Date(
                      tournament.registrationDeadline,
                    ).toLocaleString([], {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
                  </strong>
                </div>
              </div>
            </>
          )}

          {activeSection === 'Participants' && (
            <>
              <h3>Participants</h3>
              <p>
                {tournament.players + (isRegistered ? 1 : 0)}
                {' participants currently listed.'}
              </p>
              <p className="cx-tournament-preview-note">
                Individual participant profiles will appear here when connected to the tournament system.
              </p>
            </>
          )}

          {activeSection === 'Standings' && (
            <>
              <h3>Standings</h3>
              <p className="cx-tournament-preview-note">
                Tournament rankings and tiebreak calculations will appear here after results are available.
              </p>
            </>
          )}

          {activeSection === 'Pairings' && (
            <>
              <h3>Pairings</h3>
              <p className="cx-tournament-preview-note">
                Round pairings will be displayed here when the tournament pairing system is connected.
              </p>
            </>
          )}

          {activeSection === 'Games' && (
            <>
              <h3>Tournament Games</h3>
              <p className="cx-tournament-preview-note">
                Tournament games and game history will appear here when game records are available.
              </p>
            </>
          )}

          {activeSection === 'Rules' && (
            <>
              <h3>Rules and Regulations</h3>

              <ul className="cx-tournament-rules">
                {tournament.rules.map((rule, index) => (
                  <li key={index}>{rule}</li>
                ))}
              </ul>
            </>
          )}
        </section>

        {tournament.status === 'Upcoming' && (
          <section className="cx-tournament-registration">
            <h3>Registration</h3>

            {isRegistered ? (
              <>
                <p className="cx-tournament-registration-status">
                  <Check size={16} />
                  You are registered for this tournament.
                </p>

                <button
                  type="button"
                  className="cx-tournament-withdraw-button"
                  onClick={handleRegistration}
                >
                  Withdraw Registration
                </button>
              </>
            ) : (
              <>
                <p>
                  {isFull
                    ? 'This tournament has reached its participant capacity.'
                    : registrationClosed
                      ? 'Registration is closed.'
                      : 'Registration is available for this tournament.'}
                </p>

                <button
                  type="button"
                  className="cx-tournament-register-button"
                  disabled={isFull || registrationClosed}
                  onClick={handleRegistration}
                >
                  {isFull
                    ? 'Tournament Full'
                    : registrationClosed
                      ? 'Registration Closed'
                      : 'Register for Tournament'}
                </button>
              </>
            )}
          </section>
        )}

        {tournament.status === 'Live' && (
          <section className="cx-tournament-registration">
            <h3>Tournament in Progress</h3>
            <p>
              Live tournament participation and games are not connected yet.
            </p>
          </section>
        )}

        {tournament.status === 'Ended' && (
          <section className="cx-tournament-registration">
            <h3>Tournament Completed</h3>
            <p>
              This tournament has ended. Review its available information above.
            </p>
          </section>
        )}

        <p className="cx-tournament-preview-note cx-tournament-final-note">
          Frontend prototype. Registration and saved tournaments are stored locally on this device. They are not synchronized with a server.
        </p>
      </div>
    </main>
  )
}

export default TournamentDetailsPage
