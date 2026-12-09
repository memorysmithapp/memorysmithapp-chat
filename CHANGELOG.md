# Changelog

All notable changes to this repository are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this repository adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- The workspace of the chat: `memorysmithapp-chat-frontend` (a page in React that says which version an environment serves and which MemorySmith it pairs with), `memorysmithapp-chat-backend/apps/api` (an API on Lambda answering `/api/health`) and `memorysmithapp-chat-infra` (the CDK of both environments, `chat.stg.memorysmith.app` paired with MemorySmith staging and `chat.memorysmith.app` with production, one host each for the page and the API, the delivery roles per environment, the budgets of the chat, a guard that refuses to deploy an environment whose MemorySmith is not serving, and the smoke); the workflow *Staging*, by hand; *Release* delivers production before it tags; *Quality* type-checks, tests, builds and synthesizes the projects and checks the direction between them (#5).
- Sign-in with the MemorySmith account of the environment, the chat being a connector of MemorySmith's MCP server with its own client metadata document; the tokens stay in the API, the browser holding an HttpOnly cookie; ADR-007 (#6).
- Chat subscriptions: status, models, storage and usage quotas and subagent caps, read by the API from the person the token names; the project `memorysmithapp-chat-tools` with `pnpm tools onboard`, `subscription set`, `report subscriptions`, `report usage` and `models`; INV-09 and ADR-014 (#7).
- Projects, conversations and attachments in DynamoDB and S3 under the subscription's key, uploads sent straight to S3 after their room is taken, deletions that give the room back; the stack `MemorysmithChat{Staging|Production}Data`; ADR-008 (#8).
- Conversations with Bedrock models streamed as they are written, through an application inference profile per model and environment, with the failures of a model in words; ADR-011 (#9).
- The MemorySmith tools offered to the model from the server's list at every run, each call shown collapsed with its arguments and result, and a run the person can stop; ADR-009 (#10).
- Conversations opened inside a notebook and an agent profile, the system prompt assembled from MemorySmith at every run and shown to the person, nothing of MemorySmith kept (#11).
- The guardrail of each environment on every model call, INV-10, an intervention shown as such; ADR-010 (#12).
- The metering of every call and its estimated cost, the usage quota held before a call with the date it renews, and the usage of a month per model and per conversation; the estimate compared once with Cost Explorer on staging, recorded in ADR-011 (#13).
- Agent definitions whose models, tools and budget the chat enforces, the policy shown in the conversation; ADR-012 (#14).
- Subagents through the tool `delegate_to_agent`, within the depth, concurrency and budget of the root policy and the subscription, each delegation shown with its model and cost; ADR-013 (#15).
- A conversation's notebooks: one main notebook it reads and writes and up to eight auxiliary ones it only reads, chosen on MemorySmith's notebook cards with its tag filter; a run reads the context, the note templates and the agent profiles of every one of them, and the chat refuses a tool call outside them and a write outside the main one, by the `readOnlyHint` the server declares; the rules `RN-NBK-001` to `RN-NBK-003`; ADR-015 (#19, #21).
- The gear of a conversation, a dialog of six tabs: its notebooks; its agent definition or model, with the models the subscription grants, their prices and what each is good for; the context a run would start with, grouped by notebook (`GET /api/conversations/:id/context`); each model call with what was sent and what came back, without its text (`GET /api/conversations/:id/calls`); its Bedrock settings, temperature or top P, an output ceiling and stop sequences, sent in `inferenceConfig`; and the events of its runs; the rule `RN-CHAT-005` (#19, #22).
- The person's face and name as MemorySmith shows them, read from its session at every load: their Gravatar, their initials or their picture, uploaded or taken from their identity provider, and the Gravatar when MemorySmith does not answer; `MEMORYSMITH_API_ORIGIN`, the API of the same MemorySmith; the rule `RN-AUTH-004` (#26).
- Teams, in place of agent definitions: a profile of MemorySmith that leads, or the default assistant, and profiles that take the tasks it delegates, each on its model, with no description of their own, the tools, the budget per conversation and the limits of the delegations; `delegate_to_agent` reaches a member by its profile's name and describes it with its profile's description; the page *Teams* and `/api/teams` replace *Agents* and `/api/agents`; the rules `RN-AGT` and `RN-DEL` restated; ADR-016 supersedes ADR-012 and ADR-013 (#28).
- `docs/PRD.md` §6 to §9: the journeys, the rules `RN-AUTH` to `RN-DEL`, the quality requirements and the acceptance criteria (#6–#15).

### Changed

- The page takes MemorySmith's look, its tokens, faces, symbol and light, dark and system themes: a header with the search over the conversations (Ctrl K) and an account menu with the subscription's figures, the theme and the language; the conversations grouped by day with their cost and no model; a composer that chooses no model; the sign-in as MemorySmith's card; projects no longer offered by the page; `PUT /api/conversations/:id` changes the agent definition, the model, the notebooks and the Bedrock settings, and `GET /api/memorysmith/notebooks` answers each notebook's description, count, tags and access; `RN-CHAT-001` and `RN-CTX-001` and `RN-CTX-004` restated (#19, #20).
- The gear chooses a conversation's notebooks in two combos, the main one and the auxiliary ones, each option with the notebook's name, description, notes and access, a search over the name and the description and the tag filter; and who answers it, one agent, a profile of its main notebook on a model, or a team with who leads and who takes tasks; the composer names who answers; `RN-NBK-001` restated (#27, #28).
- The page draws MemorySmith's components, not only its colors, copied from `memorysmithapp-frontend`: the button with one blue action per screen, what is chosen in Tinta, chips as neutral labels, the segmented control, the tabs, the fields, the notebook card with its strip, the user menu with its usage bars, the header's menu row with the conversations, the agent definitions and the usage, the sign-in card, the line icons, and the environment banner outside production (#25).
- The workflows *Staging* and *Release* deploy the stack `…Data` with the others; the smoke of a delivery also reads the client metadata document of the sign-in; check 7 of `scripts/quality.mjs` holds the direction of `memorysmithapp-chat-tools`, and INV-07 names it (#7, #8).
- `SDLC.md` §3: a workflow started by hand reaches `main` first, by a `chore/` branch holding only its file, because GitHub dispatches only a workflow whose file is on the default branch; `.github/workflows/staging.yml` reaches `main` that way (#5).
- The repository adopts `memorysmithapp-template` v0.5.4: `AGENTS.md`, `README.md` and `package.json` name `memorysmithapp-chat`; `docs/PRD.md` and `docs/ARCHITECTURE.md` keep their skeletons and the description of the parts kept; the version restarts at `0.1.0` and the changelog names this repository (#1).
- The purpose is restated as a standard assistant over Amazon Bedrock, integrated with MemorySmith and governed by each person's chat subscription, in `AGENTS.md`, `README.md`, `package.json`, `docs/PRD.md` and the GitHub description; `docs/PRD.md` states the problem, the audience, the scope, the principles and the ubiquitous language (#3).

### Fixed

- The failure of a run no longer vanishes from the conversation when the run ends: it is kept after the person's message and left out of what a model receives, and a message refused before its run goes back to the composer with the failure beside it; RN-CHAT-004 (#18).

[unreleased]: https://github.com/memorysmithapp/memorysmithapp-chat/commits/main
