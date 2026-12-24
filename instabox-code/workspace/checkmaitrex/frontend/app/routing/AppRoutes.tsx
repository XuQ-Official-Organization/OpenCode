import { lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import AppLayout from '../layouts/AppLayout'

// Route-level lazy imports keep the initial mobile shell smaller.
const MaitronXPage = lazy(() => import('../../shared/features/assistant/frontend/pages/MaitronXPage'))
const HomePage = lazy(() => import('../../home/frontend/pages/HomePage'))

const PlayPage = lazy(() => import('../../play/frontend/pages/PlayPage'))
const PlayDestinationPage = lazy(() => import('../../play/frontend/pages/PlayDestinationPage'))
const PlayComputerPage = lazy(() => import('../../play/frontend/pages/PlayComputerPage'))
const PlayFriendPage = lazy(() => import('../../play/frontend/pages/PlayFriendPage'))
const SendChallengeLinkPage = lazy(() => import('../../play/frontend/pages/SendChallengeLinkPage'))
const PlayCoachPage = lazy(() => import('../../play/frontend/pages/PlayCoachPage'))
const PlayTournamentsPage = lazy(() => import('../../play/frontend/pages/PlayTournamentsPage'))
const TournamentDetailsPage = lazy(() => import('../../play/frontend/pages/TournamentDetailsPage'))
const LocalGamePage = lazy(() => import('../../play/frontend/pages/LocalGamePage'))
const ComputerGamePage = lazy(() => import('../../play/frontend/pages/ComputerGamePage'))
const AnalysisPage = lazy(() => import('../../play/frontend/pages/AnalysisPage'))
const OpeningsPage = lazy(() => import('../../play/frontend/pages/OpeningsPage'))
const GameHistoryPage = lazy(() => import('../../play/frontend/pages/GameHistoryPage'))
const LeaderboardPage = lazy(() => import('../../play/frontend/pages/LeaderboardPage'))
const LiquidGlassLabPage = lazy(() => import('../../play/frontend/pages/LiquidGlassLabPage'))

const PuzzlesPage = lazy(() => import('../../puzzles/frontend/pages/PuzzlesPage'))
const PuzzleDestinationPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleDestinationPage'))
const PlayPuzzlesPage = lazy(() => import('../../puzzles/frontend/pages/PlayPuzzlesPage'))
const PuzzleLevelPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleLevelPage'))
const PuzzleThemesPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleThemesPage'))
const PuzzleThemeCategoryPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleThemeCategoryPage'))
const PuzzleThemeDetailPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleThemeDetailPage'))
const PuzzleThemeSetPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleThemeSetPage'))
const PuzzleXStreakPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleXStreakPage'))
const PuzzleStormPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleStormPage'))
const PuzzleRushPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleRushPage'))
const PuzzleBattlePage = lazy(() => import('../../puzzles/frontend/pages/PuzzleBattlePage'))
const PuzzleTurboPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleTurboPage'))
const PuzzleDashboardPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleDashboardPage'))
const PuzzleHistoryPage = lazy(() => import('../../puzzles/frontend/pages/PuzzleHistoryPage'))

const LearnPage = lazy(() => import('../../learn/frontend/pages/LearnPage'))
const WatchPage = lazy(() => import('../../watch/frontend/pages/WatchPage'))

const MorePage = lazy(() => import('../../more/frontend/pages/MorePage'))
const SettingsPage = lazy(() => import('../../more/frontend/pages/SettingsPage'))
const AccountSettingsPage = lazy(() => import('../../more/frontend/pages/AccountSettingsPage'))
const LegalCenterPage = lazy(() => import('../../more/frontend/pages/LegalCenterPage'))

const ProfileModule = () => import('../../shared/features/profile/frontend/pages/ProfilePage')
const ProfilePage = lazy(() => ProfileModule().then((module) => ({ default: module.default })))
const ProfileRatingsPage = lazy(() => ProfileModule().then((module) => ({ default: module.ProfileRatingsPage })))
const ProfileGamesPage = lazy(() => ProfileModule().then((module) => ({ default: module.ProfileGamesPage })))
const ProfileFriendsPage = lazy(() => ProfileModule().then((module) => ({ default: module.ProfileFriendsPage })))
const ProfileAchievementsPage = lazy(() => ProfileModule().then((module) => ({ default: module.ProfileAchievementsPage })))
const EditProfilePage = lazy(() => import('../../shared/features/profile/frontend/pages/EditProfilePage'))
const TitleApplicationPage = lazy(() => import('../../shared/features/profile/frontend/pages/TitleApplicationPage'))
const ProfileSelectionModule = () => import('../../shared/features/profile/frontend/pages/ProfileSelectionPages')
const FlairSelectionPage = lazy(() => ProfileSelectionModule().then((module) => ({ default: module.FlairSelectionPage })))
const CountrySelectionPage = lazy(() => ProfileSelectionModule().then((module) => ({ default: module.CountrySelectionPage })))
const ProfileAvatarSelectionPage = lazy(() => import('../../shared/features/profile/frontend/pages/ProfileAvatarSelectionPage'))
const ProfileCoverSelectionPage = lazy(() => import('../../shared/features/profile/frontend/pages/ProfileCoverSelectionPage'))

const NotificationsPage = lazy(() => import('../../shared/features/notifications/frontend/pages/NotificationsPage'))
const StreakPage = lazy(() => import('../../shared/features/streak/frontend/pages/StreakPage'))
const SearchPage = lazy(() => import('../../shared/features/search/frontend/pages/SearchPage'))

function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<AppLayout />}>

        {/* SHARED FEATURES */}

        <Route
          path="notifications"
          element={<NotificationsPage />}
        />

        <Route
          path="profile/select-flair"
          element={<FlairSelectionPage />}
        />

        <Route
          path="profile/select-country"
          element={<CountrySelectionPage />}
        />

        <Route
          path="profile/select-avatar"
          element={<ProfileAvatarSelectionPage />}
        />

        <Route
          path="profile/select-cover"
          element={<ProfileCoverSelectionPage />}
        />

        <Route
          path="profile/edit"
          element={<EditProfilePage />}
        />

        <Route
          path="profile/title-application"
          element={<TitleApplicationPage />}
        />

        <Route
          path="profile/ratings"
          element={<ProfileRatingsPage />}
        />

        <Route
          path="profile/games"
          element={<ProfileGamesPage />}
        />

        <Route
          path="profile/friends"
          element={<ProfileFriendsPage />}
        />

        <Route
          path="profile/achievements"
          element={<ProfileAchievementsPage />}
        />

        <Route
          path="profile"
          element={<ProfilePage />}
        />

        <Route
          path="streak"
          element={<StreakPage />}
        />

        <Route
          path="search"
          element={<SearchPage />}
        />

        {/* HOME */}

        <Route
          index
          element={<HomePage />}
        />

        <Route
            path="maitronx"
           element={<MaitronXPage />}
        />
        {/* PLAY */}

        <Route
          path="play"
          element={<PlayPage />}
        />

        <Route path="play/now" element={<LocalGamePage />} />

        <Route path="play/local" element={<LocalGamePage />} />

        <Route
          path="play/computer"
          element={<PlayComputerPage />}
        />

        <Route path="play/computer/game" element={<ComputerGamePage />} />

        <Route path="analysis" element={<AnalysisPage />} />

        <Route path="openings" element={<OpeningsPage />} />

        <Route path="history" element={<GameHistoryPage />} />

        <Route path="leaderboard" element={<LeaderboardPage />} />

        <Route path="liquid-glass-lab" element={<LiquidGlassLabPage />} />

        <Route
          path="play/friend"
          element={<PlayFriendPage />}
        />

        <Route
          path="invite/:inviteCode"
          element={<PlayDestinationPage title="Friend Invite" />}
        />

        <Route
          path="play/friend/challenge"
          element={<SendChallengeLinkPage />}
        />

        <Route path="play/friend/pass-and-play" element={<LocalGamePage />} />

        <Route
          path="play/coach"
          element={<PlayCoachPage />}
        />

        <Route
          path="play/tournaments"
          element={<PlayTournamentsPage />}
        />

        <Route
          path="play/tournaments/:tournamentId"
          element={<TournamentDetailsPage />}
        />

        {/* PUZZLES */}

        <Route
          path="puzzles"
          element={<PuzzlesPage />}
        />

        <Route
          path="puzzles/play"
          element={<PlayPuzzlesPage />}
        />

        <Route
            path="puzzles/dashboard"
           element={<PuzzleDashboardPage />}
         />

        <Route
           path="puzzles/dashboard/:mode"
          element={<PuzzleDashboardPage />}
         />

        <Route
          path="puzzles/history"
          element={<PuzzleHistoryPage />}
       />
        
        <Route
          path="puzzles/area/:areaId/level/:level"
          element={<PuzzleLevelPage />}
        />

        {/* PUZZLE THEMES */}

        <Route
          path="puzzles/themes"
          element={<PuzzleThemesPage />}
        />

        <Route
          path="puzzles/themes/:categorySlug"
          element={<PuzzleThemeCategoryPage />}
        />

        <Route
          path="puzzles/themes/:categorySlug/:themeSlug"
          element={<PuzzleThemeDetailPage />}
        />

        <Route
          path="puzzles/themes/:categorySlug/:themeSlug/:setId"
          element={<PuzzleThemeSetPage />}
        />

        <Route
          path="puzzles/streak"
         element={<PuzzleXStreakPage />}
        />

       <Route
           path="puzzles/storm"
           element={<PuzzleStormPage />}
        />
        
        <Route
          path="puzzles/rush"
          element={<PuzzleRushPage />}
        />

      <Route
        path="puzzles/battle"
       element={<PuzzleBattlePage />}
       />

       <Route
          path="puzzles/turbo"
          element={<PuzzleTurboPage />}
        />
        
        <Route
          path="puzzles/:section"
          element={<PuzzleDestinationPage />}
        />

        {/* LEARN */}

        <Route
          path="learn"
          element={<LearnPage />}
        />

        {/* WATCH */}

        <Route
          path="watch"
          element={<WatchPage />}
        />

{/* MORE */}

<Route
  path="more"
  element={<MorePage />}
/>

<Route
  path="settings"
  element={<SettingsPage />}
/>

        <Route
  path="settings/account"
  element={<AccountSettingsPage />}
/>

                {/* LEGAL CENTER */}

        <Route
          path="legal"
          element={<LegalCenterPage />}
        />

        <Route
          path="terms"
          element={<LegalCenterPage />}
        />

        <Route
          path="privacy"
          element={<LegalCenterPage />}
        />

        <Route
          path="cookies"
          element={<LegalCenterPage />}
        />

        <Route
          path="copyright"
          element={<LegalCenterPage />}
        />

        <Route
          path="licenses"
          element={<LegalCenterPage />}
        />

        <Route
          path="community-guidelines"
          element={<LegalCenterPage />}
        />

        <Route
          path="fair-play"
          element={<LegalCenterPage />}
        />

        <Route
          path="child-safety"
          element={<LegalCenterPage />}
        />

        <Route
          path="membership-terms"
          element={<LegalCenterPage />}
        />

        <Route
          path="refund-policy"
          element={<LegalCenterPage />}
        />

        <Route
          path="ai-policy"
          element={<LegalCenterPage />}
        />
        
<Route
  path="corporate"
  element={<Navigate to="/more" replace />}
/>

      </Route>
    </Routes>
  )
}

export default AppRoutes
