# Security Policy

## Release status

This repository is still in pre-production development. There is no declared production release or supported production deployment at this time. Do not assume that a draft pull request or staging blueprint is a production-supported version.

## Reporting a vulnerability

Please do not disclose suspected vulnerabilities in public issues, pull requests, discussions, or commit messages.

- If GitHub private vulnerability reporting is enabled for this repository, use the repository's **Security** tab to submit a private report.
- If private vulnerability reporting is unavailable, contact the repository owner through a private channel already established with the maintainers. Do not guess or publish a contact address.
- Include the affected commit or release, impact, prerequisites, and a minimal reproduction. Avoid including real credentials, personal data, customer data, or production secrets.
- Allow the maintainers a reasonable opportunity to investigate and coordinate a fix before public disclosure.

## Credential handling

- Never commit API tokens, passwords, private keys, recovery keys, session cookies, or live provider credentials.
- Do not paste secrets into public issues or pull requests. Use the relevant provider's secret manager only after explicit owner approval.
- Treat test credentials as disposable and synthetic. CI jobs that execute upstream release binaries must not receive deployment credentials or production secrets.

## Production safety

- A passing unit test or CI runtime smoke is not evidence of production readiness.
- Do not merge draft PRs, deploy Workers, alter databases, configure DNS/tunnels, enable paid services, or activate external providers without explicit owner approval.
- Production release requires independent security review, staging verification, documented rollback, owner approval, deployment, and post-deployment verification.
