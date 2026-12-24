
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronRight,
  CircleUserRound,
  Clock3,
  Crown,
  History, 
  Info,
  FileText,
  KeyRound,
  LifeBuoy,
  Link2,
  LockKeyhole,
  Mail,
  MonitorSmartphone,
  ShieldCheck,
  Smartphone,
  UserRound,
  UserRoundCheck,
  X,
  AlertTriangle,
} from 'lucide-react'
import '../styles/AccountSettingsPage.css'

type ProfileData = {
  accountName?: string
  username?: string
  firstName?: string
  lastName?: string
  country?: string
  location?: string
  profilePhoto?: string
  profileAvatar?: string
}

type DialogInfo = {
  title: string
  description: string
  warning?: boolean
}

const readProfile = (): ProfileData => {
  try {
    const saved = localStorage.getItem('cx-profile-preview')
    return saved ? JSON.parse(saved) : {}
  } catch {
    return {}
  }
}

function AccountSettingsPage() {
  const navigate = useNavigate()
  const [profile] = useState<ProfileData>(readProfile)
  const [dialog, setDialog] = useState<DialogInfo | null>(null)

  const displayName =
    profile.accountName ||
    `${profile.firstName || ''} ${profile.lastName || ''}`.trim() ||
    'Player Name'

  const username = profile.username || '@playername'
  const country =
    profile.country === 'PH' ? 'Philippines' : profile.country || 'Not specified'
  const location = profile.location || 'Not specified'

  const showDialog = (
    title: string,
    description: string,
    warning = false
  ) => {
    setDialog({ title, description, warning })
  }


  const SectionHeading = ({
    icon: Icon,
    title,
    description,
  }: {
    icon: typeof UserRound
    title: string
    description: string
  }) => (
    <div className="cmx-account-section-heading">
      <span className="cmx-account-section-icon">
        <Icon size={18} />
      </span>
      <div>
        <h2>{title}</h2>
        <p>{description}</p>
      </div>
    </div>
  )

  const InfoRow = ({
    label,
    value,
  }: {
    label: string
    value: string
  }) => (
    <div className="cmx-account-info-row">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  )

  const ActionRow = ({
    icon: Icon,
    title,
    description,
    status,
    actionLabel = 'Manage',
    onClick,
    warning = false,
  }: {
    icon: typeof UserRound
    title: string
    description: string
    status?: string
    actionLabel?: string
    onClick: () => void
    warning?: boolean
  }) => (
    <div className="cmx-account-action-row">
      <span className="cmx-account-action-icon">
        <Icon size={18} />
      </span>

      <div className="cmx-account-action-copy">
        <strong>{title}</strong>
        <span>{description}</span>
        {status && (
          <small className="cmx-account-status">{status}</small>
        )}
      </div>

      <button
        type="button"
        className={`cmx-account-action-button ${
          warning ? 'is-warning' : ''
        }`}
        onClick={onClick}
      >
        {actionLabel}
        <ChevronRight size={15} />
      </button>
    </div>
  )

  return (
    <main className="cmx-account-page">
      <header className="cmx-account-header">
        <button
          type="button"
          className="cmx-account-back"
          onClick={() => navigate('/settings')}
          aria-label="Back to Settings"
        >
          <ArrowLeft size={19} />
          <span>Settings</span>
        </button>

        <div className="cmx-account-heading">
          <span className="cmx-account-eyebrow">
            CHECKMAÎTRÉX APP
          </span>
          <h1>Account Settings</h1>
          <p>Manage your account information and security preferences.</p>
        </div>
      </header>

      <div className="cmx-account-content">
        <section className="cmx-account-overview">
          <div className="cmx-account-avatar">
            {profile.profilePhoto ? (
              <img src={profile.profilePhoto} alt="Profile" />
            ) : (
              <CircleUserRound size={42} />
            )}
          </div>

          <div className="cmx-account-identity">
            <h2>{displayName}</h2>
            <p>{username}</p>
            <span className="cmx-account-preview-label">
              FRONTEND PREVIEW
            </span>
          </div>

          <button
            type="button"
            className="cmx-account-edit-profile"
            onClick={() => navigate('/profile/edit')}
          >
            Edit Profile
            <ChevronRight size={15} />
          </button>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={UserRound}
            title="Account Information"
            description="Your account identity and registration details."
          />

          <div className="cmx-account-panel">
            <InfoRow label="CMX Account ID" value="Not assigned" />
            <InfoRow label="Account Creation Date" value="Not available" />
            <InfoRow label="Account Type" value="Preview Account" />
            <InfoRow label="Account Status" value="Local Preview" />
          </div>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={UserRoundCheck}
            title="Personal Information"
            description="Information displayed on your player profile."
          />

          <div className="cmx-account-panel">
            <InfoRow label="First Name" value={profile.firstName || 'Not specified'} />
            <InfoRow label="Last Name" value={profile.lastName || 'Not specified'} />
            <InfoRow label="Country" value={country} />
            <InfoRow label="Location" value={location} />

            <button
              type="button"
              className="cmx-account-panel-link"
              onClick={() => navigate('/profile/edit')}
            >
              Edit Personal Information
              <ChevronRight size={16} />
            </button>
          </div>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={Link2}
            title="Connected Accounts"
            description="Manage external and CheckmaîtréX account connections."
          />

          <div className="cmx-account-panel">
            <ActionRow
              icon={Mail}
              title="Gmail Account"
              description="Google account connection"
              status="Not connected"
              actionLabel="Connect"
              onClick={() =>
                showDialog(
                  'Connect Gmail Account',
                  'Google sign-in and account linking are not available in this frontend-only version.'
                )
              }
            />

            <ActionRow
              icon={UserRound}
              title="CMX Account"
              description="CheckmaîtréX account connection"
              status="Not connected"
              actionLabel="Connect"
              onClick={() =>
                showDialog(
                  'Connect CMX Account',
                  'CMX account linking will require the CheckmaîtréX authentication backend.'
                )
              }
            />

            <div className="cmx-account-note">
              <Info size={15} />
              <span>
                Last Connected: No connection record available.
              </span>
            </div>
          </div>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={ShieldCheck}
            title="Account Security"
            description="Review your password, authentication, and device security."
          />

          <div className="cmx-account-panel">
            <ActionRow
              icon={ShieldCheck}
              title="Two-Factor Authentication"
              description="Add another layer of account protection."
              status="Not configured"
              actionLabel="Set Up"
              onClick={() =>
                showDialog(
                  'Two-Factor Authentication',
                  '2FA setup requires a secure authentication backend. No security setting has been changed.'
                )
              }
            />

            <ActionRow
              icon={KeyRound}
              title="Change Password"
              description="Update your account password."
              status="Last Password Change: Not available"
              actionLabel="Change"
              onClick={() =>
                showDialog(
                  'Change Password',
                  'Password changes are not available until the account authentication backend is implemented.'
                )
              }
            />

            <ActionRow
              icon={History}
              title="Login Activity"
              description="Review recent account sign-in activity."
              status="No activity records available"
              actionLabel="View"
              onClick={() =>
                showDialog(
                  'Login Activity',
                  'Login history will appear here after account authentication and activity logging are implemented.'
                )
              }
            />

            <ActionRow
              icon={MonitorSmartphone}
              title="Active Sessions"
              description="Review devices currently signed in."
              status="No session records available"
              actionLabel="View"
              onClick={() =>
                showDialog(
                  'Active Sessions',
                  'Active session management requires backend session tracking.'
                )
              }
            />

            <ActionRow
              icon={Smartphone}
              title="Trusted Devices"
              description="Review devices trusted by your account."
              status="No trusted devices recorded"
              actionLabel="View"
              onClick={() =>
                showDialog(
                  'Trusted Devices',
                  'Trusted device management is not active in this frontend-only version.'
                )
              }
            />
          </div>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={Crown}
            title="Membership"
            description="Review your CheckmaîtréX membership information."
          />

          <div className="cmx-account-panel">
            <InfoRow label="Current Membership" value="No membership data" />
            <InfoRow label="Membership Tier" value="Not available" />
            <InfoRow label="Membership Status" value="Not verified" />
            <InfoRow label="Expiration Date" value="Not available" />

            <button
              type="button"
              className="cmx-account-panel-link"
              onClick={() =>
                showDialog(
                  'Manage Membership',
                  'Membership management will be connected to the official membership system in a future backend update.'
                )
              }
            >
              Manage Membership
              <ChevronRight size={16} />
            </button>
          </div>
        </section>

        <section className="cmx-account-section">
          <SectionHeading
            icon={LifeBuoy}
            title="Account Recovery"
            description="Review your recovery and verification options."
          />

          <div className="cmx-account-panel">
            <InfoRow label="Recovery Email" value="Not added" />
            <InfoRow label="Email Verification" value="Not verified" />

            <ActionRow
              icon={Mail}
              title="Account Recovery Options"
              description="Manage ways to recover account access."
              status="Not configured"
              actionLabel="Manage"
              onClick={() =>
                showDialog(
                  'Account Recovery',
                  'Recovery email and account recovery settings require verified account services.'
                )
              }
            />
          </div>
        </section>
        <section className="cmx-account-section">
          <SectionHeading
            icon={FileText}
            title="Legal & Policies"
            description="Review the rules, policies, and legal information for CheckmaîtréX."
          />

          <div className="cmx-account-panel">
            <ActionRow
              icon={FileText}
              title="Legal Center"
              description="View Terms of Service, Privacy Policy, and other legal documents."
              actionLabel="View"
              onClick={() => navigate('/legal')}
            />
          </div>
        </section>
        <section className="cmx-account-section cmx-account-control-section">
          <SectionHeading
            icon={LockKeyhole}
            title="Account Control"
            description="Account status and permanent account actions."
          />

          <div className="cmx-account-panel">
            <ActionRow
              icon={Clock3}
              title="Deactivate Account"
              description="Temporarily deactivate your account."
              actionLabel="Deactivate"
              warning
              onClick={() =>
                showDialog(
                  'Deactivate Account',
                  'Account deactivation is not available in this frontend-only version. No account changes have been made.',
                  true
                )
              }
            />

            <ActionRow
              icon={AlertTriangle}
              title="Delete Account"
              description="Permanently request account deletion."
              actionLabel="Delete"
              warning
              onClick={() =>
                showDialog(
                  'Delete Account',
                  'Account deletion is not available in this frontend-only version. No account or profile data has been deleted.',
                  true
                )
              }
            />
          </div>
        </section>

        <div className="cmx-account-footer-note">
          <Info size={15} />
          <p>
            This page is currently a frontend preview. Account
            authentication, security controls, connected accounts,
            membership verification, and account management will
            require backend integration.
          </p>
        </div>
      </div>

      {dialog && (
        <div
          className="cmx-account-dialog-backdrop"
          onClick={() => setDialog(null)}
        >
          <section
            className="cmx-account-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cmx-account-dialog-title"
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="cmx-account-dialog-close"
              onClick={() => setDialog(null)}
              aria-label="Close dialog"
            >
              <X size={19} />
            </button>

            <span
              className={`cmx-account-dialog-icon ${
                dialog.warning ? 'is-warning' : ''
              }`}
            >
              {dialog.warning ? (
                <AlertTriangle size={23} />
              ) : (
                <Info size={23} />
              )}
            </span>

            <h2 id="cmx-account-dialog-title">{dialog.title}</h2>
            <p>{dialog.description}</p>

            <button
              type="button"
              className="cmx-account-dialog-button"
              onClick={() => setDialog(null)}
            >
              Got It
            </button>
          </section>
        </div>
      )}
    </main>
  )
}

export default AccountSettingsPage
