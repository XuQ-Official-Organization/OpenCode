# Project Separation and Session Charter

## Session Separation — Non-Negotiable

This assignment applies ONLY to Session 1 (OpenCode Remote Coordinator).

### Session 1: OpenCode Remote Coordinator
- **Repository**: `XuQ-Official-Organization/OpenCode`
- **Target branch**: `feat/remote-coordinator`
- **Purpose**: Permanent Customized OpenCode App Server
- **Components**: 3,000 total
  - Skills: 1,000
  - Tools: 1,000
  - Subagents: 1,000

### Session 2: Independent OpenCode AI System
- **Purpose**: Independent OpenCode AI System
- **Status**: Separate from Session 1
- **Restrictions**: Do not modify or merge its architecture

### Session 3: Temporary InstaBox OpenCode Server
- **Purpose**: Temporary server
- **Status**: Separate from Session 1
- **Restrictions**: Do not modify or merge its architecture

## Cross-Session Isolation

- No cross-session dependencies
- No silent file, credential, service, database, or execution responsibility transfers
- No shared mutable state between sessions

## Local Development vs Production

**Local Development** (this repository):
- Implementation and testing only
- No production deployment
- No production database writes
- No production secret modifications

**Production Deployment**:
- Separate Cloudflare Workers infrastructure
- Production database in Cloudflare D1
- Production secrets in Worker secret bindings
- Requires owner approval for deployment

## Component Architecture

The platform implements the unified subsystem:

**OpenCode Component Intelligence & Execution Platform (OC-CIEP)**

### Core Components

1. **Component Registry** (`src/registry.mjs`)
   - Skills, Tools, Subagents management
   - Metadata, categories, tags, sources
   - Versions, licenses, dependencies
   - Security classifications, lifecycle state

2. **Task Ledger** (`src/ledger.mjs`)
   - Durable task records
   - Single-writer guarantees
   - CAS leases, fencing epochs
   - Idempotent operations

3. **Task Scheduler** (`src/scheduler.mjs`)
   - Task scheduling and prioritization
   - Bounded concurrency
   - Retry policies, timeouts

4. **Fencing** (`src/fencing.mjs`)
   - Distributed mutual exclusion
   - Fence epoch management
   - Lock acquisition and release

5. **Quota Manager** (`src/quota.mjs`)
   - Resource quotas
   - Usage tracking
   - Rate limiting

6. **Runtime Supervisor** (`src/supervisor.mjs`)
   - Health monitoring
   - Restart policies
   - Failure recovery

7. **Monitor** (`src/monitor.mjs`)
   - Metrics collection
   - Incident management
   - Health summary

8. **Credential Broker** (`src/broker.mjs`)
   - Secure credential storage
   - Encryption at rest
   - Access auditing

## Implementation Progress

| Component | Status | Files |
|-----------|--------|-------|
| Component Registry | VERIFIED | registry.mjs |
| Task Ledger | VERIFIED | ledger.mjs |
| Task Scheduler | VERIFIED | scheduler.mjs |
| Fencing | VERIFIED | fencing.mjs |
| Quota Manager | VERIFIED | quota.mjs |
| Runtime Supervisor | VERIFIED | supervisor.mjs |
| Monitor | VERIFIED | monitor.mjs |
| Credential Broker | VERIFIED | broker.mjs |
| Main Entry Point | VERIFIED | index.js |

## Next Steps

1. Install dependencies
2. Create skills, tools, and subagents
3. Configure for Cloudflare Workers deployment
4. Set up CI/CD pipeline
5. Production deployment (requires owner approval)