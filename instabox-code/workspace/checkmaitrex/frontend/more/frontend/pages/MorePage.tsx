
import { useNavigate } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  BookOpen,
  CalendarDays,
  ChevronRight,
  Compass,
  Download,
  Eye,
  FileText,
  GraduationCap,
  HelpCircle,
  Lightbulb,
  Medal,
  MessageCircle,
  Newspaper,
  Search,
  Settings,
  Shield,
  Trophy,
  User,
  UserRound,
  Users,
} from 'lucide-react'
import '../styles/MorePage.css'

type MoreItem = {
  label: string
  description: string
  icon: React.ElementType
  path?: string
}

type MoreSection = {
  title: string
  description: string
  items: MoreItem[]
}

const moreSections: MoreSection[] = [
  {
    title: 'Play & Improve',
    description: 'Tools and resources to develop your chess skills.',
    items: [
      { label: 'Analysis', description: 'Review and analyze chess positions.', icon: Activity },
      { label: 'Explorer', description: 'Explore chess openings and positions.', icon: Compass },
      { label: 'Practice', description: 'Improve through focused training.', icon: GraduationCap },
      { label: 'Insights', description: 'Discover your playing patterns.', icon: Lightbulb },
      { label: 'Vision', description: 'Develop your chessboard awareness.', icon: Eye },
      { label: 'Solo Chess', description: 'Enjoy individual chess challenges.', icon: User },
    ],
  },
  {
    title: 'Competition & Community',
    description: 'Connect with players and take part in competitions.',
    items: [
      { label: 'Events', description: 'Discover upcoming chess events.', icon: CalendarDays },
      { label: 'Tournaments', description: 'Explore competitive tournaments.', icon: Trophy, path: '/play/tournaments' },
      { label: 'Leaderboard', description: 'View player rankings.', icon: Medal },
      { label: 'Friends', description: 'View and connect with friends.', icon: Users, path: '/profile/friends' },
      { label: 'Messages', description: 'Communicate with other players.', icon: MessageCircle },
      { label: 'Forums', description: 'Join chess discussions.', icon: FileText },
      { label: 'Clubs & Teams', description: 'Discover chess communities.', icon: Shield },
    ],
  },
  {
    title: 'Media & Information',
    description: 'Explore chess content, updates, and resources.',
    items: [
      { label: 'Articles', description: 'Read chess articles and guides.', icon: BookOpen },
      { label: 'News', description: 'Stay updated with chess news.', icon: Newspaper },
      { label: 'Downloads', description: 'Access available chess resources.', icon: Download },
      { label: 'Help Center', description: 'Find help and platform information.', icon: HelpCircle },
      { label: 'Legal Center', description: 'Review CheckmaîtréX policies and legal documents.', icon: FileText, path: '/legal' },
    ],
  },
  {
    title: 'Your Account',
    description: 'Manage your player profile and account information.',
    items: [
      { label: 'Membership', description: 'Explore CheckmaîtréX membership.', icon: Medal },
      { label: 'Profile', description: 'View your player profile.', icon: UserRound, path: '/profile' },
      { label: 'Stats', description: 'Review your chess ratings.', icon: BarChart3, path: '/profile/ratings' },
      { label: 'Achievements', description: 'View your earned achievements.', icon: Trophy, path: '/profile/achievements' },
      { label: 'Settings', description: 'Manage your preferences.', icon: Settings, path: '/settings' },
      { label: 'Support', description: 'Get assistance with your account.', icon: Search },
    ],
  },
]

function MorePage() {
  const navigate = useNavigate()

  return (
    <main className="more-page">
      <header className="more-page-header">
        <div>
          <span className="more-page-eyebrow">CHECKMAÎTRÉX</span>
          <h1>More</h1>
          <p>
            Explore more features, tools, and options
            within CheckmaîtréX.
          </p>
        </div>
      </header>

      <div className="more-page-content">
        {moreSections.map((section, index) => (
          <section className="more-section" key={section.title}>
            <div className="more-section-heading">
              <div>
                <span className="more-section-number">
                  SECTION {String(index + 1).padStart(2, '0')}
                </span>
                <h2>{section.title}</h2>
                <p>{section.description}</p>
              </div>
            </div>

            <div className="more-items-grid">
              {section.items.map((item) => {
                const Icon = item.icon
                const available = Boolean(item.path)

                return (
                  <button
                    type="button"
                    className={`more-item-card ${available ? 'available' : 'coming-soon'}`}
                    key={item.label}
                    onClick={() => item.path && navigate(item.path)}
                    disabled={!available}
                  >
                    <span className="more-item-icon">
                      <Icon size={20} />
                    </span>

                    <span className="more-item-copy">
                      <strong>{item.label}</strong>
                      <span>{item.description}</span>
                      {!available && (
                        <small>COMING SOON</small>
                      )}
                    </span>

                    {available && (
                      <ChevronRight
                        className="more-item-arrow"
                        size={18}
                      />
                    )}
                  </button>
                )
              })}
            </div>
          </section>
        ))}
      </div>
    </main>
  )
}

export default MorePage
