
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  ShieldCheck,
  Scale,
  Copyright,
  Users,
  Trophy,
  CreditCard,
  BrainCircuit,
  Cookie,
  BookOpen,
} from 'lucide-react'
import '../styles/LegalCenterPage.css'

type LegalSection = {
  heading: string
  paragraphs: string[]
  bullets?: string[]
}

type LegalDocument = {
  slug: string
  title: string
  category: string
  description: string
  sections: LegalSection[]
}

const documents: LegalDocument[] = [
  {
    slug: 'terms',
    title: 'Terms of Service',
    category: 'General Legal',
    description: 'The general conditions governing the use of CheckmaîtréX services.',
    sections: [
      {
        heading: '1. About These Terms',
        paragraphs: [
          'These Terms of Service are a preliminary policy draft for the CheckmaîtréX ecosystem, which is intended to operate under the XûQ parent organization.',
          'The final legal operator, registered entity details, and applicable contracting information must be confirmed before these Terms become effective.',
          'These Terms may apply to the CheckmaîtréX App, Chess Club, Official Store, Chess Academy, and other services that expressly adopt them. A service may also publish additional terms.',
        ],
      },
      {
        heading: '2. Eligibility and Children',
        paragraphs: [
          'CheckmaîtréX intends to support users of different ages. Use by children is subject to applicable age requirements, parental or guardian authorization, and child-protection safeguards.',
          'Users below 13 must not create an account or submit personal information until an appropriate, legally compliant and verifiable parental-consent process is implemented for their location.',
          'Where local law sets a higher age threshold or additional requirements, those requirements apply.',
        ],
      },
      {
        heading: '3. CMX Account',
        paragraphs: [
          'A CMX Account is intended to provide a central account identity across participating CheckmaîtréX services.',
          'Account sharing, impersonation, false registration information, unauthorized access, and attempts to compromise another account are prohibited.',
          'Account creation, authentication, recovery, connected accounts, and security controls are not represented as operational while the required backend systems are unavailable.',
        ],
      },
      {
        heading: '4. Acceptable Use',
        paragraphs: [
          'Users must use the services lawfully and respectfully. They must not interfere with service operations, abuse other users, exploit vulnerabilities, distribute malicious code, or attempt unauthorized access.',
          'Users must respect intellectual property rights, privacy rights, competition rules, and the safety of other members.',
        ],
      },
      {
        heading: '5. Chess and Competition',
        paragraphs: [
          'Chess activities must follow applicable game, tournament, and fair-play rules.',
          'Cheating, prohibited engine assistance, rating manipulation, match fixing, collusion, and deliberate disruption of competitions may result in review or enforcement under the Fair Play Policy.',
        ],
      },
      {
        heading: '6. Membership and Payments',
        paragraphs: [
          'Paid memberships and other paid services may be introduced in the future. Their price, billing period, benefits, renewal conditions, cancellation process, and payment provider must be disclosed before purchase.',
          'Users may cancel future recurring renewals through the method made available for the relevant service. Cancellation does not automatically create a right to a refund for a period or benefit already supplied, except where required by law or where an approved system-related remedy applies.',
          'Nothing in these Terms removes consumer rights that cannot legally be waived.',
        ],
      },
      {
        heading: '7. Intellectual Property',
        paragraphs: [
          'Original CheckmaîtréX materials may be protected by copyright, trademark, and other intellectual property laws. Ownership and licensing must be established for each work and must not be assumed solely from branding or organizational affiliation.',
          'Third-party software, fonts, images, chess engines, libraries, and other materials remain subject to their respective owners and license terms.',
          'Users retain ownership of original content they create, subject to the limited service license described in the Copyright and Intellectual Property Policy.',
        ],
      },
      {
        heading: '8. Suspension and Termination',
        paragraphs: [
          'Access may be restricted or suspended when reasonably necessary to protect users, investigate suspected violations, maintain service security, or comply with law.',
          'Where appropriate and legally permitted, users will receive notice and an opportunity to raise a concern or appeal.',
          'Account deletion and data handling are subject to the Privacy Policy and applicable retention obligations.',
        ],
      },
      {
        heading: '9. Service Availability and Disclaimers',
        paragraphs: [
          'Services may change, be interrupted, or become unavailable during maintenance, security incidents, or technical failures.',
          'To the extent permitted by law, services are provided subject to their availability and without guarantees that every feature will be uninterrupted, error-free, or suitable for every purpose.',
          'Mandatory consumer protections and other non-waivable legal rights remain unaffected.',
        ],
      },
      {
        heading: '10. Changes and Contact',
        paragraphs: [
          'These Terms may be updated as services, legal requirements, and operational arrangements change. Material changes should be communicated through an appropriate notice.',
          'General legal inquiries: xuq.official@gmail.com. CheckmaîtréX service and privacy inquiries: checkmaitrex.app@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'privacy',
    title: 'Privacy Policy',
    category: 'General Legal',
    description: 'How personal information may be collected, used, protected, and managed.',
    sections: [
      {
        heading: '1. Policy Status and Responsible Organization',
        paragraphs: [
          'This is a preliminary Privacy Policy draft for the CheckmaîtréX ecosystem, intended to operate under XûQ. The final legal data controller, registered entity, and contact details must be confirmed before publication.',
          'The policy applies to participating CheckmaîtréX services that link to it. Additional service-specific notices may explain processing for the App, Chess Club, Official Store, Academy, and future services.',
        ],
      },
      {
        heading: '2. Information That May Be Processed',
        paragraphs: [
          'Depending on the feature a user chooses to use, the ecosystem may process account identifiers, email addresses, names, usernames, profile images, country, location information, chess games, ratings, rankings, learning progress, social activity, communications, device information, security logs, and transaction records.',
          'Not every category is collected by every service. Information should only be collected when it is necessary for a specified purpose and supported by an appropriate legal basis.',
          'The current frontend preview may store profile-preview information in the browser. This is not the same as a live account database or a verified backend account.',
        ],
      },
      {
        heading: '3. Purposes of Processing',
        paragraphs: [
          'Information may be used to provide and maintain requested services, manage CMX Accounts, display profiles, support chess games and learning features, protect accounts, provide customer support, process memberships, prevent abuse, and comply with legal obligations.',
          'Optional analytics and product-improvement activities should be disclosed separately where required. Consent-based processing must be specific, informed, freely given, and withdrawable where applicable.',
        ],
      },
      {
        heading: '4. Connected Accounts and Shared CMX Identity',
        paragraphs: [
          'A CMX Account is intended to act as a shared identity across participating CheckmaîtréX services. Information may be shared between those services only where necessary, transparently disclosed, and supported by an appropriate legal basis and safeguards.',
          'Gmail or other Google account connections may support authentication, account linking, notifications, or recovery, depending on the feature implemented. The exact data received from Google must be disclosed when the integration is configured.',
        ],
      },
      {
        heading: '5. AI and Automated Improvement',
        paragraphs: [
          'Depending on the AI features implemented, chess activity, puzzle and learning activity, app usage patterns, and AI interactions may be considered for service improvement.',
          'Sensitive personal information, passwords, payment credentials, authentication tokens, and account recovery secrets must not be used for general AI training or improvement.',
          'Optional AI improvement must use appropriate privacy safeguards, notices, consent or other lawful basis, retention limits, and user controls. Information about children requires additional protections.',
          'AI-generated responses may be incomplete or inaccurate and should not be treated as guaranteed facts.',
        ],
      },
      {
        heading: '6. Cookies, Local Storage, and Analytics',
        paragraphs: [
          'The services may use browser storage, cookies, or similar technologies for essential functions, preferences, security, analytics, or other disclosed purposes.',
          'Optional analytics and tracking should be controlled through an appropriate preference or consent mechanism where required by law.',
          'The technologies actually used, their purposes, and relevant providers must be listed in the Cookie Policy before the applicable features are launched.',
        ],
      },
      {
        heading: '7. Service Providers and Data Sharing',
        paragraphs: [
          'Infrastructure, hosting, database, authentication, email, analytics, payment, and other providers may process information on behalf of the relevant service when selected and configured.',
          'Possible providers under consideration include GitHub, Cloudflare, Supabase, Firebase, Vercel, and Google. These are planning possibilities only; this draft does not claim that every provider is currently connected or receives user data.',
          'Information must not be sold to advertisers. Sharing with affiliates, service providers, or other parties must have a defined purpose, lawful basis, appropriate agreements, and safeguards.',
        ],
      },
      {
        heading: '8. Security and Retention',
        paragraphs: [
          'Appropriate technical and organizational safeguards should be selected based on the information and risks involved. No online system can be guaranteed to be completely secure.',
          'Information should be retained only as long as necessary for the disclosed purpose, legal obligations, dispute resolution, or legitimate security needs. Detailed retention periods must be established before backend launch.',
          'A documented incident-response process must be prepared. Required notifications will be made in accordance with applicable law.',
        ],
      },
      {
        heading: '9. User Rights',
        paragraphs: [
          'Subject to applicable law, users may have rights to be informed, access information, correct inaccurate information, request deletion, request a copy or portability where available, object to or restrict certain processing, withdraw consent, and raise a complaint with the relevant authority.',
          'Requests may be sent to checkmaitrex.app@gmail.com. Identity checks may be needed to protect the account holder and prevent unauthorized disclosure.',
        ],
      },
      {
        heading: '10. Children and International Users',
        paragraphs: [
          'Children receive additional privacy protections. Where parental authorization or verifiable parental consent is required, the relevant processing must not begin until the required process is implemented and completed.',
          'The ecosystem is intended for international availability. Processing must be assessed against the laws applicable to the user and service, including rules on children, international transfers, and local privacy rights.',
        ],
      },
      {
        heading: '11. Updates and Contact',
        paragraphs: [
          'This policy must be reviewed whenever data practices, providers, features, or legal requirements change.',
          'Privacy inquiries: checkmaitrex.app@gmail.com. Parent organization inquiries: xuq.official@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'cookies',
    title: 'Cookie Policy',
    category: 'General Legal',
    description: 'Information about cookies, local storage, and similar technologies.',
    sections: [
      {
        heading: '1. Scope',
        paragraphs: [
          'This Cookie Policy is a draft describing how CheckmaîtréX may use cookies, local storage, pixels, SDKs, and similar technologies after those technologies are selected and implemented.',
          'The current frontend preview may use browser local storage for profile-preview information. This does not establish that advertising cookies or analytics trackers are active.',
        ],
      },
      {
        heading: '2. Technology Categories',
        bullets: [
          'Strictly necessary technologies: required for core operation, security, or user-requested functions.',
          'Preference technologies: remember settings such as language or display preferences.',
          'Analytics technologies: help understand service performance and usage, where lawfully enabled.',
          'Marketing technologies: may be used only if introduced, properly disclosed, and consented to where required.',
        ],
        paragraphs: [
          'The final policy must identify the actual technologies, providers, purposes, and retention periods used by each service.',
        ],
      },
      {
        heading: '3. Consent and Controls',
        paragraphs: [
          'Where consent is required, optional technologies must not be activated before valid consent. Users should be able to change or withdraw their preferences.',
          'Browser settings may also allow users to manage or delete certain storage technologies, although disabling essential technologies may affect service functionality.',
        ],
      },
      {
        heading: '4. Contact and Updates',
        paragraphs: [
          'Questions about this policy may be sent to checkmaitrex.app@gmail.com. This policy must be updated when actual technologies are deployed or changed.',
        ],
      },
    ],
  },
  {
    slug: 'copyright',
    title: 'Copyright and Intellectual Property Policy',
    category: 'Intellectual Property',
    description: 'Ownership, permitted use, user content, and infringement reporting.',
    sections: [
      {
        heading: '1. Original Materials',
        paragraphs: [
          'CheckmaîtréX may contain original branding, writing, designs, software, graphics, educational materials, and other creative works. The creator, legal owner, and license status of each work must be documented.',
          'XûQ is the intended parent organization, but the final ownership or transfer of rights must be established through valid legal documentation. Organizational branding alone does not transfer copyright ownership.',
        ],
      },
      {
        heading: '2. Third-Party Materials',
        paragraphs: [
          'Third-party software, fonts, icons, chess engines, images, libraries, and other materials remain subject to their respective owners and licenses.',
          'No third-party work may be treated as owned by XûQ or CheckmaîtréX merely because it appears in a service. Materials must undergo license and permission review before use, including commercial-use compatibility where relevant.',
          'Open-source license texts and required notices should be made available through the Open-Source Licenses and Third-Party Notices page.',
        ],
      },
      {
        heading: '3. User Content',
        paragraphs: [
          'Users retain ownership of original content they create and submit, subject to rights they may have granted to others.',
          'By submitting content, users grant the relevant CheckmaîtréX service a limited, non-exclusive license to host, store, reproduce, display, and technically distribute that content only as reasonably necessary to operate, secure, and provide the requested service.',
          'This service license should end or be limited when the content is deleted, subject to backups, legal obligations, dispute handling, and other disclosed retention needs.',
          'Use of user content in public promotions requires separate permission. Private messages and non-public content must not be used for marketing.',
        ],
      },
      {
        heading: '4. Prohibited Use',
        bullets: [
          'Unauthorized copying, redistribution, resale, or commercial exploitation of protected materials.',
          'Removing copyright notices or falsely claiming another person’s work.',
          'Uploading content without the necessary rights or permissions.',
          'Using CheckmaîtréX branding in a way that falsely suggests endorsement or affiliation.',
        ],
        paragraphs: [
          'Written permission may be required for uses outside the permissions expressly granted by the relevant license or law.',
        ],
      },
      {
        heading: '5. Reporting Infringement',
        paragraphs: [
          'A copyright report should identify the protected work, the allegedly infringing material and its location, the reporter’s contact details, a good-faith explanation, and a statement that the information is accurate and that the reporter is authorized to act.',
          'Reports may be sent to xuq.official@gmail.com with the subject line Copyright Report.',
          'The designated representative may review a report, request further information, restrict or remove material where appropriate, notify affected users when appropriate, and consider a counter-notification where applicable law requires or permits it.',
        ],
      },
      {
        heading: '6. Repeat Infringement and Contact',
        paragraphs: [
          'Repeated or serious infringement may result in content restrictions, account suspension, or termination, subject to applicable law and a fair review process.',
          'This process is a general policy draft and is not a representation that a particular statutory notice-and-takedown system has already been implemented.',
        ],
      },
    ],
  },
  {
    slug: 'licenses',
    title: 'Open-Source Licenses and Third-Party Notices',
    category: 'Intellectual Property',
    description: 'Notices and license information for external software and materials.',
    sections: [
      {
        heading: '1. Purpose',
        paragraphs: [
          'CheckmaîtréX may use open-source software and third-party materials. Their authors retain the rights granted to them under the applicable licenses.',
          'This page will list each included component, its version, copyright notice, license, and any required attribution or source-code offer.',
        ],
      },
      {
        heading: '2. Current Status',
        paragraphs: [
          'The complete software and asset inventory is not yet finalized. This page is therefore a placeholder and must be completed from the actual repository, dependency lockfiles, and asset records before public launch.',
          'No component should be represented as approved for commercial use until its license has been reviewed.',
        ],
      },
      {
        heading: '3. Contact',
        paragraphs: [
          'Questions or requests concerning third-party notices may be sent to xuq.official@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'community-guidelines',
    title: 'Community Guidelines',
    category: 'User and Community Protection',
    description: 'Standards for respectful, safe, and responsible participation.',
    sections: [
      {
        heading: '1. Respectful Participation',
        paragraphs: [
          'Treat other players, students, members, staff, and visitors respectfully. Harassment, threats, bullying, discrimination, impersonation, and targeted abuse are not acceptable.',
        ],
      },
      {
        heading: '2. Content and Conduct',
        bullets: [
          'Do not publish unlawful, threatening, exploitative, or abusive content.',
          'Do not share another person’s private information without permission.',
          'Do not upload content that infringes another person’s rights.',
          'Do not spam, scam, impersonate, or manipulate other users.',
          'Do not attempt to bypass safety controls or moderation measures.',
        ],
        paragraphs: [
          'Additional restrictions may apply to messaging, public profiles, images, comments, and other community features.',
        ],
      },
      {
        heading: '3. Child Safety',
        paragraphs: [
          'Features used by children must include age-appropriate safeguards. Messaging, public visibility, friend requests, and user-generated content may be limited based on age, risk, and applicable law.',
          'Users must not attempt to exploit, groom, threaten, or otherwise endanger a child. Suspected child-safety concerns should be reported promptly.',
        ],
      },
      {
        heading: '4. Reporting and Enforcement',
        paragraphs: [
          'Users should report suspected violations through the reporting tools made available by the relevant service or by contacting checkmaitrex.app@gmail.com.',
          'Reports may be reviewed and may lead to content removal, feature restrictions, suspension, or other proportionate action. An appeal process should be provided where appropriate.',
        ],
      },
    ],
  },
  {
    slug: 'fair-play',
    title: 'Fair Play Policy',
    category: 'User and Community Protection',
    description: 'Rules protecting chess integrity, ratings, games, and competitions.',
    sections: [
      {
        heading: '1. Fair Competition',
        paragraphs: [
          'Players are expected to compete honestly and follow the rules of the game, tournament, and relevant competition.',
        ],
      },
      {
        heading: '2. Prohibited Conduct',
        paragraphs: [],
        bullets: [
          'Using unauthorized chess engines or outside assistance during games where prohibited.',
          'Rating manipulation, deliberate result manipulation, or match fixing.',
          'Collusion, sandbagging, or intentionally disrupting fair competition.',
          'Sharing accounts or impersonating another player.',
          'Exploiting bugs or technical vulnerabilities to gain an unfair advantage.',
        ],
      },
      {
        heading: '3. Review and Enforcement',
        paragraphs: [
          'The service may review game records and relevant technical information when reasonably necessary to investigate suspected fair-play violations.',
          'Reviews should use proportionate methods, protect personal information, and provide an opportunity to challenge a decision where appropriate.',
          'Possible measures include warnings, rating adjustments where justified, tournament removal, temporary restrictions, or account suspension.',
        ],
      },
      {
        heading: '4. Contact',
        paragraphs: [
          'Fair-play concerns may be sent to checkmaitrex.app@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'child-safety',
    title: "Children's Privacy and Safety Policy",
    category: 'User and Community Protection',
    description: 'Additional safeguards for children and parental or guardian involvement.',
    sections: [
      {
        heading: '1. Children and Age Requirements',
        paragraphs: [
          'CheckmaîtréX intends to support users of different ages, including children, where legally permitted and where suitable protections are available.',
          'A child below 13 must not register or submit personal information until a legally appropriate, verifiable parental-consent process is implemented for the child’s location.',
          'Other countries may require parental authorization up to a different age. The relevant local age threshold must be checked before offering the service in that location.',
        ],
      },
      {
        heading: '2. Parental and Guardian Involvement',
        paragraphs: [
          'Where required, a parent or legal guardian must be given clear information about the information collected, the purposes of processing, relevant sharing, retention, and the rights available to the child and parent.',
          'The service must use a verification method reasonably designed to confirm parental authorization where the law requires it.',
        ],
      },
      {
        heading: '3. Child-Friendly Design and Safety',
        paragraphs: [],
        bullets: [
          'Use clear and age-appropriate privacy explanations.',
          'Provide suitable controls for profile visibility and social interactions.',
          'Apply safeguards to messaging, friend requests, comments, and public content.',
          'Provide accessible reporting and safety-support processes.',
          'Avoid collecting more information than is necessary.',
        ],
      },
      {
        heading: '4. Data Rights and Contact',
        paragraphs: [
          'Parents, guardians, and children may have rights to access, correct, delete, or otherwise manage personal information, subject to applicable law and appropriate verification.',
          'Privacy and child-safety inquiries: checkmaitrex.app@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'membership-terms',
    title: 'Membership Terms',
    category: 'Commercial Policies',
    description: 'Conditions for paid memberships, subscriptions, and benefits.',
    sections: [
      {
        heading: '1. Membership Availability',
        paragraphs: [
          'Membership tiers, prices, benefits, eligibility, and availability may vary by service and location. A membership is not active merely because it appears in a frontend preview.',
          'The applicable purchase screen must disclose the exact benefits, price, billing interval, renewal terms, and provider before payment.',
        ],
      },
      {
        heading: '2. Billing and Renewal',
        paragraphs: [
          'If recurring billing is introduced, users must be told when and how charges occur and how to cancel future renewals.',
          'Payment processing will be handled by a provider selected and disclosed before the relevant purchase is offered.',
        ],
      },
      {
        heading: '3. Cancellation and Changes',
        paragraphs: [
          'Users may cancel future renewals using the method provided for the service. Cancellation generally does not reverse a period or benefit already supplied, except where required by law or under an applicable refund remedy.',
          'Membership benefits, prices, and terms may change with reasonable notice, subject to existing purchase commitments and applicable law.',
        ],
      },
      {
        heading: '4. Contact',
        paragraphs: [
          'Membership inquiries: checkmaitrex.app@gmail.com.',
        ],
      },
    ],
  },
  {
    slug: 'refund-policy',
    title: 'Refund and Cancellation Policy',
    category: 'Commercial Policies',
    description: 'Rules for cancellation, refunds, and service-related payment problems.',
    sections: [
      {
        heading: '1. General Approach',
        paragraphs: [
          'Refund eligibility depends on the service, purchase terms, payment provider rules, and applicable consumer law.',
          'A completed or used service may generally be non-refundable where legally permitted, but this does not remove mandatory refund rights.',
        ],
      },
      {
        heading: '2. System Problems',
        paragraphs: [
          'If a system problem prevents a user from receiving a paid membership or purchased benefit, the service may review the issue and provide an appropriate remedy, which may include a refund, replacement, correction, or extension.',
          'The remedy depends on the nature of the failure, evidence available, payment-provider requirements, and applicable law.',
        ],
      },
      {
        heading: '3. Cancellation and Requests',
        paragraphs: [
          'Cancellation of future recurring payments should be available through a clear process. Users should retain confirmation of cancellation.',
          'Refund requests may be sent to checkmaitrex.app@gmail.com with the relevant order reference and a description of the issue. Do not send passwords or full payment-card details.',
        ],
      },
      {
        heading: '4. Mandatory Rights',
        paragraphs: [
          'Nothing in this policy limits consumer rights or remedies that cannot lawfully be excluded or restricted.',
        ],
      },
    ],
  },
  {
    slug: 'ai-policy',
    title: 'AI Usage Policy',
    category: 'Technology and AI',
    description: 'How AI features may be used and what users should understand about them.',
    sections: [
      {
        heading: '1. AI Features',
        paragraphs: [
          'CheckmaîtréX may introduce AI-powered chess analysis, tutoring, chat assistance, explanations, learning support, and moderation features. The actual features and providers will be disclosed when selected and deployed.',
        ],
      },
      {
        heading: '2. Accuracy and User Responsibility',
        paragraphs: [
          'AI-generated content may be incomplete, inaccurate, outdated, or unsuitable for a particular situation. Users should verify important information and should not treat AI output as a guaranteed result.',
          'AI features must not be used to harass, exploit, deceive, or endanger others.',
        ],
      },
      {
        heading: '3. Data and Improvement',
        paragraphs: [
          'Depending on the feature and applicable legal basis, chess activity, puzzle and learning activity, app usage patterns, and AI interactions may be processed to improve services.',
          'Sensitive personal information, passwords, payment credentials, authentication tokens, and account recovery secrets must not be used for general AI training or improvement.',
          'Optional improvement activities must have clear notices, appropriate consent or other lawful basis, user controls, retention limits, and additional protections for children.',
        ],
      },
      {
        heading: '4. Human Review and Safety',
        paragraphs: [
          'Automated moderation or other consequential decisions should include suitable safeguards and human review or appeal mechanisms where appropriate and required by law.',
          'AI providers and their data practices must be reviewed before integration.',
        ],
      },
      {
        heading: '5. Contact',
        paragraphs: [
          'AI-related privacy or policy questions may be sent to checkmaitrex.app@gmail.com.',
        ],
      },
    ],
  },
]

const routeAliases: Record<string, string> = {
  '/terms': 'terms',
  '/privacy': 'privacy',
  '/cookies': 'cookies',
  '/copyright': 'copyright',
  '/licenses': 'licenses',
  '/community-guidelines': 'community-guidelines',
  '/fair-play': 'fair-play',
  '/child-safety': 'child-safety',
  '/membership-terms': 'membership-terms',
  '/refund-policy': 'refund-policy',
  '/ai-policy': 'ai-policy',
}

type LegalCenterPageProps = {
  initialSlug?: string
}

function LegalCenterPage({ initialSlug }: LegalCenterPageProps) {
  const navigate = useNavigate()
  const location = useLocation()

  const slug =
    initialSlug ||
    routeAliases[location.pathname] ||
    location.pathname.split('/').filter(Boolean).pop() ||
    ''

  const activeDocument = documents.find((item) => item.slug === slug)

  const openDocument = (documentSlug: string) => {
    const alias = Object.entries(routeAliases).find(
      ([, value]) => value === documentSlug
    )?.[0]

    navigate(alias || `/legal/${documentSlug}`)
  }

  return (
    <main className="cmx-legal-page">
      <header className="cmx-legal-header">
        <button
          type="button"
          className="cmx-legal-back"
          onClick={() => navigate('/more')}
        >
          <ArrowLeft size={17} />
          <span>Back to More</span>
        </button>

        <div className="cmx-legal-brand">
          <span className="cmx-legal-eyebrow">XÛQ · PARENT ORGANIZATION</span>
          <h1>Legal Center</h1>
          <p>CheckmaîtréX Ecosystem</p>
        </div>
      </header>

      <div className="cmx-legal-content">
        <div className="cmx-legal-draft-notice">
          <ShieldCheck size={19} />
          <div>
            <strong>DRAFT — NOT EFFECTIVE</strong>
            <p>
              These documents are preliminary drafts and are not yet approved
              or effective legal agreements. They must be reviewed and completed
              before public launch.
            </p>
          </div>
        </div>

        {activeDocument ? (
          <article className="cmx-legal-document">
            <button
              type="button"
              className="cmx-legal-back-link"
              onClick={() => navigate('/legal')}
            >
              <ArrowLeft size={15} />
              All legal documents
            </button>

            <span className="cmx-legal-category">
              {activeDocument.category}
            </span>
            <h2>{activeDocument.title}</h2>
            <p className="cmx-legal-description">
              {activeDocument.description}
            </p>

            <div className="cmx-legal-meta">
              <span>Policy owner: XûQ — proposed</span>
              <span>Effective date: Pending approval</span>
              <span>Version: Draft 0.1</span>
              <span>Last updated: November 19, 2026</span>
            </div>

            {activeDocument.sections.map((section) => (
              <section className="cmx-legal-section" key={section.heading}>
                <h3>{section.heading}</h3>

                {section.paragraphs.map((paragraph, index) => (
                  <p key={index}>{paragraph}</p>
                ))}

                {section.bullets && (
                  <ul>
                    {section.bullets.map((bullet) => (
                      <li key={bullet}>{bullet}</li>
                    ))}
                  </ul>
                )}
              </section>
            ))}

            <div className="cmx-legal-contact">
              <strong>Contact Information</strong>
              <p>General legal inquiries: xuq.official@gmail.com</p>
              <p>CheckmaîtréX privacy and service inquiries: checkmaitrex.app@gmail.com</p>
            </div>

            <button
              type="button"
              className="cmx-legal-all-button"
              onClick={() => navigate('/legal')}
            >
              View All Legal Documents
              <ChevronRight size={16} />
            </button>
          </article>
        ) : (
          <>
            <section className="cmx-legal-intro">
              <span className="cmx-legal-eyebrow">POLICIES & AGREEMENTS</span>
              <h2>Legal information for the ecosystem.</h2>
              <p>
                Review the policies that are intended to govern the
                CheckmaîtréX App and participating services under XûQ.
              </p>
            </section>

            <div className="cmx-legal-groups">
              {[
                {
                  title: 'General Legal Documents',
                  icon: FileText,
                  slugs: ['terms', 'privacy', 'cookies'],
                },
                {
                  title: 'Intellectual Property',
                  icon: Copyright,
                  slugs: ['copyright', 'licenses'],
                },
                {
                  title: 'User and Community Protection',
                  icon: Users,
                  slugs: ['community-guidelines', 'fair-play', 'child-safety'],
                },
                {
                  title: 'Commercial Policies',
                  icon: CreditCard,
                  slugs: ['membership-terms', 'refund-policy'],
                },
                {
                  title: 'Technology and AI',
                  icon: BrainCircuit,
                  slugs: ['ai-policy'],
                },
              ].map((group) => {
                const Icon = group.icon

                return (
                  <section className="cmx-legal-group" key={group.title}>
                    <div className="cmx-legal-group-heading">
                      <Icon size={18} />
                      <h3>{group.title}</h3>
                    </div>

                    {group.slugs.map((documentSlug) => {
                      const document = documents.find(
                        (item) => item.slug === documentSlug
                      )

                      if (!document) return null

                      return (
                        <button
                          type="button"
                          className="cmx-legal-document-link"
                          key={document.slug}
                          onClick={() => openDocument(document.slug)}
                        >
                          <span className="cmx-legal-document-icon">
                            {document.slug === 'privacy' ? (
                              <ShieldCheck size={18} />
                            ) : document.slug === 'fair-play' ? (
                              <Trophy size={18} />
                            ) : document.slug === 'cookies' ? (
                              <Cookie size={18} />
                            ) : document.slug === 'licenses' ? (
                              <BookOpen size={18} />
                            ) : document.slug === 'ai-policy' ? (
                              <BrainCircuit size={18} />
                            ) : (
                              <Scale size={18} />
                            )}
                          </span>

                          <span className="cmx-legal-document-copy">
                            <strong>{document.title}</strong>
                            <span>{document.description}</span>
                          </span>

                          <ChevronRight size={17} />
                        </button>
                      )
                    })}
                  </section>
                )
              })}
            </div>
          </>
        )}

        <footer className="cmx-legal-footer">
          <p>
            © 2026 XûQ · CheckmaîtréX • All rights reserved.
          </p>
          <p>
            These draft policies do not replace legal advice or approval.
          </p>
        </footer>
      </div>
    </main>
  )
}

export default LegalCenterPage
