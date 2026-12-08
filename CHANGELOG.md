# Changelog

All notable changes to this repository are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this repository adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The workspace of the chat: `memorysmithapp-chat-frontend` (a page in React that says which version an environment serves and which MemorySmith it pairs with), `memorysmithapp-chat-backend/apps/api` (an API on Lambda answering `/api/health`) and `memorysmithapp-chat-infra` (the CDK of both environments, `chat.stg.memorysmith.app` paired with MemorySmith staging and `chat.memorysmith.app` with production, one host each for the page and the API, the delivery roles per environment, the budgets of the chat, a guard that refuses to deploy an environment whose MemorySmith is not serving, and the smoke); the workflow *Staging*, by hand; *Release* delivers production before it tags; *Quality* type-checks, tests, builds and synthesizes the projects and checks the direction between them (#5).

### Changed

- `SDLC.md` §3: a workflow started by hand reaches `main` first, by a `chore/` branch holding only its file, because GitHub dispatches only a workflow whose file is on the default branch; `.github/workflows/staging.yml` reaches `main` that way (#5).
- The repository adopts `memorysmithapp-template` v0.5.4: `AGENTS.md`, `README.md` and `package.json` name `memorysmithapp-chat`; `docs/PRD.md` and `docs/ARCHITECTURE.md` keep their skeletons and the description of the parts kept; the version restarts at `0.1.0` and the changelog names this repository (#1).
- The purpose is restated as a standard assistant over Amazon Bedrock, integrated with MemorySmith and governed by each person's chat subscription, in `AGENTS.md`, `README.md`, `package.json`, `docs/PRD.md` and the GitHub description; `docs/PRD.md` states the problem, the audience, the scope, the principles and the ubiquitous language (#3).

[unreleased]: https://github.com/memorysmithapp/memorysmithapp-chat/commits/main
