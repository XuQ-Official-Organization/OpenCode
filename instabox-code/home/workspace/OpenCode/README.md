# OpenCode Remote Coordinator

A distributed component intelligence and execution platform for OpenCode.

## Purpose

This repository provides the remote coordinator functionality for OpenCode, enabling:
- Component discovery and search
- Skill, Tool, and Subagent management
- Distributed execution coordination
- Content synchronization across nodes

## Repository Structure

```
OpenCode/
├── packages/
│   └── remote-coordinator/
│       ├── src/
│       │   ├── ledger.mjs          # Durable task ledger
│       │   ├── registry.mjs        # Component registry
│       │   ├── scheduler.mjs       # Task scheduling
│       │   ├── fencing.mjs         # Fencing mechanism
│       │   ├── quota.mjs           # Quota management
│       │   ├── supervisor.mjs      # Runtime supervision
│       │   ├── monitor.mjs         # Monitoring
│       │   ├── broker.mjs          # Credential broker
│       │   └── index.js            # Main entry point
│       └── docs/                   # Documentation
├── components/                     # Skills, Tools, Subagents
│   ├── skills/
│   ├── tools/
│   └── subagents/
├── .gitignore
├── package.json
├── tsconfig.json
└── README.md
```

## Architecture Overview

### OC-CIEP (OpenCode Component Intelligence & Execution Platform)

The platform implements a unified subsystem for managing 3,000 components:

| Component | Count | Purpose |
|-----------|-------|---------|
| Skills | 1,000 | Multi-agent compatible workflows |
| Tools | 1,000 | Executable operations |
| Subagents | 1,000 | Specialized AI agents |

### Core Modules

1. **Component Registry** (`src/registry.mjs`)
   - Manages all registered components
   - Full-text search and filtering
   - Metadata, categories, tags, licenses
   - Version management

2. **Task Ledger** (`src/ledger.mjs`)
   - Durable task records
   - Single-writer guarantees
   - CAS leases, fencing epochs
   - Idempotent operations

3. **Task Scheduler** (`src/scheduler.mjs`)
   - Task scheduling and prioritization
   - Bounded concurrency (configurable)
   - Retry policies, timeouts
   - Queue management

4. **Fencing** (`src/fencing.mjs`)
   - Distributed mutual exclusion
   - Fence epoch management
   - Lock acquisition and release

5. **Quota Manager** (`src/quota.mjs`)
   - Resource quotas (per minute/hour/day/month)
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
   - Secure credential storage (AES-256-GCM)
   - Encryption at rest
   - Access auditing

## Development

```bash
npm install
npm run build
npm test
```

### Available Scripts

- `npm run dev` - Start development server
- `npm run build` - Build the project
- `npm test` - Run tests
- `npm run typecheck` - TypeScript type checking

## Component Lifecycle

Each component supports the full lifecycle:

1. Discovery → 2. Import → 3. Validation → 4. Classification → 5. Deduplication → 6. Registration → 7. Indexing → 8. Loading → 9. Execution → 10. Monitoring → 11. Versioning → 12. Updating → 13. Disabling → 14. Quarantine → 15. Removal → 16. Rollback → 17. Audit → 18. Recovery

## Security

All imported components are treated as untrusted until validated:

- Source provenance verification
- License verification
- Dependency inspection
- Schema validation
- Execution isolation
- Permission enforcement
- Audit logging

## Cloud Compatibility

The platform is designed to run on:
- Cloudflare Workers (primary)
- Railway (backup/primary)
- Render (backup)

## Integration

### OpenCode Integration

Use the native OpenCode plugin and tool registration mechanisms:

```javascript
import { ComponentRegistry } from './packages/remote-coordinator/src/registry.mjs';

const registry = new ComponentRegistry('/path/to/db.sqlite');

// Register a skill
registry.register({
  id: 'skill.frontend.react.accessibility.audit',
  type: 'skill',
  name: 'React Accessibility Auditor',
  description: 'Audit React components for accessibility issues',
  version: '1.0.0',
  source: 'opencode-community',
  license: 'MIT'
});
```

### Task Scheduler Integration

```javascript
import { TaskScheduler } from './packages/remote-coordinator/src/scheduler.mjs';

const scheduler = new TaskScheduler({ maxConcurrent: 50 });

const taskId = await scheduler.schedule('skill-run', {
  skillId: 'skill.frontend.react.accessibility.audit',
  input: { componentPath: '/src/components/Button.jsx' }
}, {
  ownerId: 'user-123',
  priority: 75
});
```

## License

Proprietary to XuQ-Official-Organization