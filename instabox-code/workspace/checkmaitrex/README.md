# CheckmaîtréX App

Official Github Repository of CheckmaîtréX  Application.

A unified digital platform featuring chess, puzzles,
learning, live chess content, community, and company services.

## Project Architecture

The application follows a permanent modular architecture.

### Frontend

The frontend is organized into six primary navigation modules:

- Home
- Play
- Puzzles
- Learn
- Watch
- More

Shared features are maintained separately under:

- Profile
- Notifications
- Search
- Streak
- Assistant

### Backend

The backend is maintained independently from the frontend.

It will contain API services, application modules,
database operations, shared services, and configuration.

## Technology Stack

- React
- TypeScript
- Vite
- Tailwind CSS
- React Router
- chess.js
- Lucide React

## Development

Install dependencies:

npm install

Start development server:

npm run dev

Build application:

npm run build

Preview production build:

npm run preview

## Implementation Coverage

See [the balanced implementation coverage matrix](docs/IMPLEMENTATION-COVERAGE.md) for the verified baseline across all seven Daily Chess Quote categories, Chess Corner libraries, primary modules, shared features, backend foundations, quality gates, and release work.

## Repository Purpose

This repository is the organized development structure
for the CheckmaîtréX App.

The original CheckmaitreX-App repository serves as
the reference for existing functionality and design.
