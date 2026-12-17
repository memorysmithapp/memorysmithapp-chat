# Changelog

All notable changes to this repository are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this repository adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- `SDLC.md` §2.1, §4, §5 and §9, `AGENTS.md` §4 and `ARCHITECTURE.md` §4: a security finding is a draft private Security Advisory, never an issue, a pull request, a commit message or a document, as MemorySmith's own `SDLC.md` §2.1 says (#32). A vulnerability of a dependency that `pnpm audit` reports is one too, one advisory per dependency to bring up. It enters a cycle by the owner's go-ahead written in it and by its GHSA identifier in the description of the version's milestone; its fix lands on that milestone's release branch, under `Security`, citing neither an issue nor the advisory; and it is closed, not published, once the workflow *Staging* delivers the fix and its smoke passes.
- `scripts/setup-repo.sh` turns private vulnerability reporting on, and reports it already in place when it is; run here, it turned the reporting on (#32). `README.md`, `ARCHITECTURE.md` §4 and `AGENTS.md` §6 list it among the settings the script applies.

### Changed

- `SDLC.md` §3: a workflow started by hand reaches `main` first, by a `chore/` branch holding only its file, because GitHub dispatches only a workflow whose file is on the default branch; `.github/workflows/staging.yml` reaches `main` that way (#5).
- The repository adopts `memorysmithapp-template` v0.5.4: `AGENTS.md`, `README.md` and `package.json` name `memorysmithapp-chat`; `docs/PRD.md` and `docs/ARCHITECTURE.md` keep their skeletons and the description of the parts kept; the version restarts at `0.1.0` and the changelog names this repository (#1).
- The purpose is restated as a standard assistant over Amazon Bedrock, integrated with MemorySmith and governed by each person's chat subscription, in `AGENTS.md`, `README.md`, `package.json`, `docs/PRD.md` and the GitHub description; `docs/PRD.md` states the problem, the audience, the scope, the principles and the ubiquitous language (#3).

[unreleased]: https://github.com/memorysmithapp/memorysmithapp-chat/commits/main
