# Architecture

How `memorysmithapp-chat` is organised, and why: what it is made of, what enforces each invariant of [`AGENTS.md` §5](../AGENTS.md#5-invariants), what it integrates with, and the decisions behind it.

Claims carry their status when it is not obvious: *observed*, *declared*, *inferred*, and **To confirm** for what was not verified ([`PRD.md`](PRD.md)).

## 1. Overview

*Instruction: what the system is made of, and how the parts relate.*

The chat is four projects in one pnpm workspace — a frontend, a backend, the infrastructure that delivers them and the owner's command line — deployed to the region of MemorySmith, `us-east-1`, as two environments, each in the AWS account `cdk.json` names for it and paired with the MemorySmith environment of the same name ([ADR-002](#adr-002-the-account-and-the-zones-of-memorysmith-with-stacks-and-names-of-the-chats-own), [ADR-003](#adr-003-each-environment-reaches-only-the-memorysmith-of-the-same-name), [ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own)):

| | staging | production |
|---|---|---|
| The chat | `chat.stg.memorysmith.app` | `chat.memorysmith.app` |
| The MemorySmith it reaches | `stg.memorysmith.app` | `memorysmith.app` |
| AWS account | `861659142587`, the chat's staging account, in the organization that gives each workload and environment an account | `364362227104`, MemorySmith's production account, where none of the chat's stacks is deployed |
| Zone its records are written in | `chat.stg.memorysmith.app`, its own, in its account | `memorysmith.app`, MemorySmith's |
| Delivered by | the workflow *Staging*, by hand | the workflow *Release*, on the merge of a cut version |

```
 person ── chat.<zone> (CloudFront) ─┬─ /*      ── S3 bucket of the page (Origin Access Control)
                                     └─ /api/*  ── Lambda function URL of the API (Origin Access Control,
                                                   AWS_IAM, RESPONSE_STREAM), never cached
                                                     ├─ DynamoDB: sessions, subscriptions, the data of each subscription
                                                     ├─ S3: attachments, which the browser uploads with a presigned POST
                                                     ├─ Bedrock: ConverseStream through an application inference profile
                                                     │  per model, under the guardrail of the environment
                                                     └─ MemorySmith of the same environment: OAuth (sign-in) and MCP
 owner ── pnpm tools ── DynamoDB (subscriptions, usage), Cognito of MemorySmith (whose account an address is)
```

One host serves both the page and the API, the API under `/api` ([ADR-004](#adr-004-the-page-and-the-api-on-one-host-the-api-a-function-url-behind-the-distribution)). The page is a single-page app, React 19 built by Vite, that reads at runtime from `/config.json` the environment, the version, the commit and the MemorySmith it pairs with, asks the API who is signed in, and draws the workspace with MemorySmith's components, copied from `memorysmithapp-frontend` — its tokens, button, header, user menu, segmented control, chips, tabs, fields, sign-in card and environment banner — so both read as one product: a header with the search over the conversations and the account menu, and under it the menu of the product, the chat, the settings and the usage; the conversations grouped by day with their cost, the conversation open with its composer, and its settings behind a gear, where combos choose its notebooks and its model or its team's lead and executors (`src/components/Combo.tsx`); the page *Settings* is the same dialog, with only its agent and Bedrock tabs, over the defaults of a new conversation; outside production, the environment and the version in the last row of the window. The API is one Lambda function on Node.js 24, a Hono app under `/api`:

- it signs people in as a connector of MemorySmith's MCP server, and keeps their tokens ([ADR-007](#adr-007-sign-in-as-a-connector-of-memorysmith));
- it admits a person by the chat subscription their token resolves to, and opens only that subscription's data, in DynamoDB and S3 ([ADR-008](#adr-008-the-data-of-a-subscription-in-dynamodb-and-s3-under-its-key), [INV-09](#inv-09-every-key-of-the-data-starts-with-the-subscription));
- it runs a conversation: the context read from MemorySmith, the model called through Bedrock, the MemorySmith tools called with the person's token, the run streamed to the page as server-sent events ([ADR-009](#adr-009-a-client-of-the-mcp-server-of-its-own-with-the-persons-token));
- every model call goes through the guardrail ([ADR-010](#adr-010-one-guardrail-per-environment-on-every-call), [INV-10](#inv-10-every-model-call-carries-the-guardrail)) and an application inference profile of the chat's ([ADR-011](#adr-011-an-application-inference-profile-per-model-and-environment)), metered against the usage quota;
- a conversation is answered by one agent, on the model it chose, which works for each task as the profile of its notebooks that fits it, or by a team, whose lead delegates parts of a task to its executors as the profiles of the conversation's notebooks, under limits the chat enforces ([ADR-018](#adr-018-one-agent-or-a-team-of-a-lead-and-executors-answers-a-conversation-and-the-account-keeps-the-defaults), [ADR-019](#adr-019-the-model-chooses-the-agent-profile-for-each-task-no-person-chooses-it)).

The owner grants and reads subscriptions with `pnpm tools`, from a workstation ([ADR-014](#adr-014-the-owners-command-line-a-fourth-project)).

The repository also holds:

- **Documents:** `.claude/CLAUDE.md` imports `AGENTS.md`; `AGENTS.md` maps the reading and the writing onto `PRD.md`, `ARCHITECTURE.md` and `SDLC.md`, which live in `docs/`, and `README.md`, and states the limits and invariants in one line each; `CHANGELOG.md` records what each version changed. The root holds only what a tool or a convention looks for there.
- **Scripts** under `scripts/`, Node only and run before anything is installed: the checks of the workflow *Quality*, the decision of the workflow *Release*, the closing of a milestone, and the setup of the repository's GitHub settings.
- **Workflows:** *Quality* on every pull request and push to `main` or a `release/` branch, *Staging* by hand, *Release* on every push to `main` ([§5](#5-operation)).
- **GitHub configuration**: the ruleset `main`, the branch protection of `main`, the write of the teams `maintainers` and `contributors`, the settings the setup script applies, and the GitHub environments `staging` and `production`.

**The direction between the projects is single** ([INV-07](#inv-07-the-projects-reference-each-other-in-one-direction)): `memorysmithapp-chat-infra` references the build of the frontend, the entry point of the backend and its catalog of models; `memorysmithapp-chat-tools` references the backend's domain and stores; the frontend and the backend reference neither each other nor the infrastructure or the tools. Infrastructure code never lives in the backend, and a stack is never defined inside it.

Each fact has one home ([`AGENTS.md` §3](../AGENTS.md#3-writing-map)): an invariant is stated in `AGENTS.md` and its mechanism here; a rule is stated in `PRD.md` and enforced where §3 says.

## 2. Layout

*Instruction: every file and directory, and what it is for.*

| Path | What it is for |
|---|---|
| `.claude/CLAUDE.md` | The single line `@../AGENTS.md`, which Claude Code imports at the start of every session and sub-agent |
| `AGENTS.md` | How an agent works here: identity, reading and writing maps, limits, invariants, verified commands, the checklist before done; at the root, where the agents that read it look for it |
| `docs/PRD.md` | What the product solves and delivers, under which rule |
| `docs/ARCHITECTURE.md` | This document |
| `docs/SDLC.md` | How a change travels from an issue to a release |
| `README.md` | What this is and how to start; at the root, where GitHub renders it |
| `CHANGELOG.md` | What changed in each version, in Keep a Changelog 1.1.0; at the root, by Keep a Changelog's convention and because the scripts read it there |
| `package.json` | The one home of the version (`version`), the package manager pinned (`packageManager`), and the scripts `quality`, `test`, `typecheck`, `test:packages` and `tools`; private, named `@memorysmithapp/chat` |
| `pnpm-workspace.yaml` | The four projects of the workspace, and esbuild allowed to install its binary |
| `pnpm-lock.yaml` | Written by pnpm |
| `memorysmithapp-chat-frontend/` | The page: `src/main.tsx` starts it, `src/App.tsx` signs in and admits, `src/components/` draws the workspace (`Workspace` the header and the conversations, `AccountMenu`, `ConversationView` a conversation or a new one, `Gear` the settings of a conversation or the defaults in tabs, `ItemView`, `Attachments`, `Usage`, `BrandSymbol`), `src/conversations.ts` the search and the groups by day, `src/preferences.ts` the theme and the language kept in the browser, `public/` MemorySmith's symbol and icons, `src/api.ts` calls the API and reads its stream, `src/transcript.ts` turns messages and run events into what a conversation shows, `src/runtime-config.ts` reads `/config.json`, `src/i18n/` holds `en_US` and `pt_BR`; `vite.config.ts` answers `/config.json` from the untracked `config.local.json` while serving on a workstation, as `config.example.json` shows |
| `memorysmithapp-chat-backend/apps/api/` | The API: `src/app.ts` the routes under `/api`, `src/settings.ts` the variables it reads, `src/handler.ts` the entry point Lambda invokes, wiring the adapters below; `src/test-support.ts` the fakes of its tests |
| `memorysmithapp-chat-backend/apps/api/src/domain/` | What holds with no AWS and no MemorySmith: `catalog.ts` the models, their prices and the cost of a call; `subscription.ts` admission and entitlement; `keys.ts` every key of the data ([INV-09](#inv-09-every-key-of-the-data-starts-with-the-subscription)); `usage.ts` the month, the renewal and the allowance of a call; `teams.ts` a conversation's team and the delegations inside it; `notebooks.ts` the notebooks of a conversation, the scope of a tool call and the inference settings; `attachments.ts` what a model reads |
| `memorysmithapp-chat-backend/apps/api/src/auth/` | `client.ts` the client metadata document, PKCE and the token endpoint of MemorySmith; `tokens.ts` the verification of an access token; `sessions.ts` the sessions and pending sign-ins |
| `memorysmithapp-chat-backend/apps/api/src/store/` | `table.ts` the port of a table and its in-memory fake; `dynamo.ts` DynamoDB; `subscriptions.ts` the subscriptions; `data.ts` the data of one subscription; `objects.ts` the attachments in S3 |
| `memorysmithapp-chat-backend/apps/api/src/bedrock/model.ts` | ConverseStream under the guardrail, its events, and the failures in words ([INV-10](#inv-10-every-model-call-carries-the-guardrail)) |
| `memorysmithapp-chat-backend/apps/api/src/mcp/client.ts` | The client of MemorySmith's MCP server |
| `memorysmithapp-chat-backend/apps/api/src/run/` | `context.ts` the system prompt read from MemorySmith; `loop.ts` a run: model calls, tool calls, delegations, quota and budgets |
| `memorysmithapp-chat-tools/` | The owner's command line, `pnpm tools` ([ADR-014](#adr-014-the-owners-command-line-a-fourth-project)): `src/main.ts` reaches AWS, `src/commands.ts` reads the arguments and writes the reports |
| `memorysmithapp-chat-infra/cdk.json` | The account, the region, both environments with the MemorySmith, the MCP server, the user pool and the client of the tokens each pairs with, the repository and the subject of its OIDC tokens |
| `memorysmithapp-chat-infra/bin/app.ts` | The CDK app; `stacks/index.ts` declares every stack of both environments and of the account |
| `memorysmithapp-chat-infra/config/environment.ts` | Reads an environment from `cdk.json`, refusing a pairing with another MemorySmith, an MCP server under another host or a user pool of another region; names the stacks |
| `memorysmithapp-chat-infra/constructs/` | `deployment.ts`: the version, the commit and the tags; `log-groups.ts`: every log group declared, tagged and kept a month; `memorysmith-ready.ts`: the guard of a deploy |
| `memorysmithapp-chat-infra/guard/` | `memorysmith-ready.ts`: whether the MemorySmith of an environment is serving; `handler.ts`: the custom resource that fails a deploy when it is not |
| `memorysmithapp-chat-infra/stacks/` | `data`, `api`, `hosting` and `release` of an environment; `github-delivery` and `budgets` of the account |
| `memorysmithapp-chat-infra/commands/` | `memorysmith-ready.ts`, the preflight of a delivery; `smoke.ts`, the read-only smoke that closes it, and its pure part in `lib/smoke.ts` |
| `memorysmithapp-chat-infra/test/` | Synth assertions of every stack, and the tests of the guard and of the smoke |
| `scripts/setup-repo.sh` | Applies the settings a copy does not carry to the repository; uses only `gh` and `jq`; the mechanism of INV-03 |
| `scripts/quality.mjs` | The checks of the workflow *Quality*, Node only |
| `scripts/quality.test.mjs` | The tests of the checks, one deliberate violation each, on `node:test` |
| `scripts/release.mjs` | Decides what the workflow *Release* does on a push to `main`: release, nothing, or fail |
| `scripts/release.test.mjs` | The tests of that decision |
| `scripts/close-milestone.mjs` | Closes the milestone of a version the workflow *Release* released, or leaves it open and names what it still holds |
| `scripts/close-milestone.test.mjs` | The tests of what it does to a milestone |
| `scripts/lib/changelog.mjs` | Reads `CHANGELOG.md`: its sections, categories, link definitions and the notes of a version |
| `.github/workflows/quality.yml` | The workflow *Quality*, job `Quality` |
| `.github/workflows/staging.yml` | The workflow *Staging*, dispatched by hand, which delivers the chosen branch to staging; it reached `main` before its cycle so that GitHub can dispatch it ([`SDLC.md` §3](SDLC.md#3-branches)) |
| `.github/workflows/release.yml` | The workflow *Release*, which delivers a merged version to production, then writes its tag and GitHub Release and closes its milestone |
| `.gitignore` | Dependencies, build output, coverage, environment files, logs, operating-system and editor files, Claude Code's personal settings and worktrees under `.claude/`, the CDK's `cdk.out/` and the frontend's `config.local.json` |
| `.editorconfig` | UTF-8, LF, two spaces, final newline |
| `LICENSE` | The MIT licence; at the root, the only place GitHub detects it |

## 3. Invariants and their mechanisms

*Instruction: one subsection per invariant of `AGENTS.md` §5, saying what enforces it, or that nothing does.*

### INV-01 The version has one home

The version lives in the `version` field of the root `package.json` and nowhere else; `CHANGELOG.md` records the versions that were cut.

**Mechanism:** check 1 of [`scripts/quality.mjs`](../scripts/quality.mjs), run by the workflow *Quality*: the root `package.json` has a SemVer `version`, and it is the latest released section of `CHANGELOG.md`; on the branch `release/vX.Y.Z` it may be ahead of it, bumping to it; before the first cut it may be `0.1.0` with no released section. That the version is written in no other file is held by the writing map and the owner's review.

### INV-02 CLAUDE.md is only the import

`.claude/CLAUDE.md` is the line `@../AGENTS.md` and nothing else, and no `CLAUDE.md` sits at the root. Claude Code expands an `@path` line into the contents of the file it names, so the instructions load in every session and sub-agent (**To confirm** here, in a session opened at this repository's root); a `CLAUDE.md` that only mentioned `AGENTS.md` in prose would leave reading it to the agent's judgement. The path resolves from the file that holds the import: inside `.claude/`, `@AGENTS.md` would import nothing (**To confirm** here). A `CLAUDE.md` at the root would load as well, beside the one in `.claude/`.

**Mechanism:** check 3 of [`scripts/quality.mjs`](../scripts/quality.mjs), run by the workflow *Quality*: `.claude/CLAUDE.md` is byte for byte `@../AGENTS.md` and an optional newline, and no `CLAUDE.md` exists at the root. The check walks no worktree under `.claude/worktrees/`, each a full copy of the repository.

### INV-03 main changes only through a pull request

**Mechanism:** two settings of the repository, the ruleset saying *how* a change reaches `main` and the branch protection saying *who* merges it.

The repository ruleset `main` (*observed* on 2026-12-08, id `29024376`), active on the default branch, with no bypass actors:

- `deletion`: the branch cannot be deleted;
- `non_fast_forward`: no force push;
- `pull_request`: every change through a pull request, with 0 required approvals and no code owner review, merge, squash and rebase allowed;
- `required_status_checks`: the check `Quality` passes before a merge.

Nobody can bypass it, administrators included (`current_user_can_bypass: never`, *observed*).

The branch protection of `main` (*observed* on 2026-12-08) restricts who can push to it to the organization's team `maintainers`, which has write on the repository; GitHub applies that restriction to merging a pull request too, so the merge of anyone outside the team is refused. `enforce_admins` is on, force pushes and deletion are off, and it requires no review and no status check of its own: those are the ruleset's. For a member of the team a merge is a permission, not a bypass, so a maintainer's own pull request merges with a green button (**To confirm** here). The team `contributors` keeps write, which the script gives it, and with it branches, pull requests, milestones and labels, and merges into a `release/vX.Y.Z`; without it a contributor falls back to the organization's base permission, read, and cannot push a branch or create a milestone. The restriction of a branch protection is available on GitHub's free plan for a public repository of an organization (*observed* on this one). A private repository of an organization on the free plan has no rulesets (**To confirm** here).

Both are settings of the repository, not files, so a copy of the repository's files does not carry them: **`scripts/setup-repo.sh`** creates them, or brings them back to this definition when they drifted. The script defines them in its own source and compares only what it sets: the ruleset rule by rule, so a parameter GitHub fills in by default does not count as drift, and the branch protection in the shape of its request, the users, teams and apps of the restriction by name. Its first run here, on 2026-12-08, created the ruleset, the write of both teams and the branch protection, and a second run changed nothing (*observed*).

### INV-04 Only the release workflow writes a tag

A version names one commit: the tag `vX.Y.Z` is written once, on the merged commit, and never moved or deleted ([`SDLC.md` §10](SDLC.md#10-release), [§11](SDLC.md#11-rollback)).

**Mechanism:** the workflow *Release* ([`.github/workflows/release.yml`](../.github/workflows/release.yml)), on every push to `main`. [`scripts/release.mjs`](../scripts/release.mjs) reads the version, releases nothing when the GitHub links at the foot of `CHANGELOG.md` do not all name `GITHUB_REPOSITORY`, releases nothing when its tag names an ancestor of `HEAD` (`git merge-base --is-ancestor`, on the full history the checkout fetches), refuses to go on when the tag names any other commit, creates only the GitHub Release when the tag names `HEAD` and the Release is missing (read with `gh api`, where any answer but found or 404 fails the run), and releases only when `CHANGELOG.md` has a section for it and the tag does not exist yet; the workflow then writes the annotated tag on `GITHUB_SHA` and the Release with that section as its notes. That nobody writes a tag by hand is held by the limit of `AGENTS.md` §4: the ruleset `main` protects the branch, not tags.

The link condition exists because a repository created from `memorysmithapp-template` receives its `CHANGELOG.md`, released sections included, in an initial commit pushed to `main`: without it, *Release* would publish the template's version there on creation. Check 6 of [`scripts/quality.mjs`](../scripts/quality.mjs) holds the other side: the foot links name the repository the check runs in, so a changelog that names another repository fails `Quality` instead of leaving *Release* to skip in silence.

### INV-05 The documents keep their form

`CHANGELOG.md` keeps the format of Keep a Changelog 1.1.0, every relative link and anchor resolves, and no document carries a version footer.

**Mechanism:** checks 2, 4 and 5 of [`scripts/quality.mjs`](../scripts/quality.mjs), run by the workflow *Quality*. Anchors are computed as GitHub computes them (lowercase, punctuation dropped, spaces as hyphens, `-1`, `-2`… for repeated headings), which is what keeps the links of `AGENTS.md` into this document from rotting silently. Code blocks and inline code are skipped, so a link or a footer quoted as code is not read as one. A footer is a line *starting* with "Last revised", "Last updated", "Revision date", "Internal document" and the like; the words inside a sentence are not one.

### INV-06 Each environment reaches only the MemorySmith of the same name

The staging of the chat reaches only MemorySmith staging, and its production only MemorySmith production ([ADR-003](#adr-003-each-environment-reaches-only-the-memorysmith-of-the-same-name)).

**Mechanism:** the MemorySmith of an environment is one field of `cdk.json`, and `environmentOf` in `memorysmithapp-chat-infra/config/environment.ts` refuses to synthesize a production that names any origin but `https://memorysmith.app`, or a staging that names it or a host outside `memorysmith.app`; `test/environments.test.ts` holds both refusals. The MCP server, the user pool and the client of the tokens an environment pairs with are fields beside it, and `environmentOf` refuses an MCP server other than `https://mcp.<host of its MemorySmith>` and a user pool of another region; `test/isolation.test.ts` holds that each environment's function is given its own. The API stack and the release stack take the origin from there alone, into the function's `MEMORYSMITH_ORIGIN` and the page's `/config.json`, and the smoke of every delivery compares what both surfaces serve with that field.

### INV-07 The projects reference each other in one direction

`memorysmithapp-chat-infra` references `memorysmithapp-chat-frontend` and `memorysmithapp-chat-backend`, and `memorysmithapp-chat-tools` references `memorysmithapp-chat-backend`; the frontend and the backend reference no other project, and nothing references the infrastructure or the tools.

**Mechanism:** check 7 of [`scripts/quality.mjs`](../scripts/quality.mjs), run by the workflow *Quality*: it reads the imports of every source file of each project, by relative path and by package name, and fails on one that reaches a project its own may not. A path written as a string, as the infrastructure names the entry point of the API, is not an import and is not read. `scripts/quality.test.mjs` makes it fail on each kind of violation.

### INV-08 An environment is deployed only where its MemorySmith is serving

No stack of an environment of the chat is created or changed while the MemorySmith of the same environment is not deployed and serving ([ADR-006](#adr-006-a-deploy-is-guarded-by-the-memorysmith-it-pairs-with)).

**Mechanism:** the custom resource `Custom::MemorySmithReady` of the API stack, on every create and on every update to another commit, runs `memorysmithProblems` of `memorysmithapp-chat-infra/guard/memorysmith-ready.ts` and fails the deploy when it finds a problem; the function of the API depends on it, and the hosting and the release stacks depend on the API stack, so nothing is changed before it passed, from a workflow or from a workstation. On delete it always succeeds. The check reads, signing in to nothing: `<origin>/config.json` names the environment and an API and a connector under the origin's host; `<api>/health` answers `ok` for the environment; `POST <connector>/mcp` answers 401 with the OAuth challenge and names the environment. Both workflows run the same check first, as `pnpm -C memorysmithapp-chat-infra memorysmith-ready`, which fails in seconds. `test/memorysmith-ready.test.ts` holds each refusal, and `test/api.test.ts` the dependency.

### INV-09 Every key of the data starts with the subscription

Every key of the data table and every object of the attachments bucket starts with the subscription the person's token resolves to, and never with one a request names ([ADR-008](#adr-008-the-data-of-a-subscription-in-dynamodb-and-s3-under-its-key)).

**Mechanism:** the code and its tests; IAM does not hold it, since the function may read and write every key of the table. `Keys` in `src/domain/keys.ts` is the only place that writes a key, and starts each with `SUB#<subscription>`; `SubscriptionData` in `src/store/data.ts` takes the subscription when it is opened and builds every key through `Keys`, the object keys of the bucket included (`<subscription>/<attachment>`). `src/app.ts` opens it in one place, the middleware that admits a person, with the subscription `Subscriptions` reads for the person the verified token names; no route reads a subscription from a request. `src/storage.test.ts` writes through every kind of route and checks that every key of the table starts with the subscription, and that a second subscription sees none of the first's data.

### INV-10 Every model call carries the guardrail

Every call of a model, by the conversation or by a subagent, goes through the guardrail of the environment ([ADR-010](#adr-010-one-guardrail-per-environment-on-every-call)).

**Mechanism:** the run calls a model only through `bedrockModelOf` in `src/bedrock/model.ts`, which puts the guardrail's identifier and version on every `ConverseStream`, with its trace and the synchronous mode of streaming, and refuses with `no_guardrail`, before anything is sent, when either is empty. The API stack declares the guardrail and its version and gives both to the function as `GUARDRAIL_ID` and `GUARDRAIL_VERSION`, without which `src/settings.ts` refuses to start. `src/run.test.ts` holds the refusal and the guarded message, and `test/api.test.ts` the variables. IAM does not condition the invocation of a model on the guardrail.

## 4. Integrations

*Instruction: every external system the project depends on, and what it uses from each.*

**AWS**, an account per environment, `us-east-1` ([ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own)): CloudFront with Origin Access Control for S3 and for Lambda, S3, Lambda (Node.js 24, arm64) with a function URL, ACM, Route 53, DynamoDB, CloudWatch Logs, AWS Budgets, IAM with GitHub OIDC, and Amazon Bedrock: `ConverseStream`, Guardrails and application inference profiles. `cdk.json` names the account of each environment, so the CDK refuses to deploy an environment anywhere else.

- *Staging* lives in `861659142587`, the chat's staging account, a member of the organization that gives each workload and environment an account (memorysmithapp/memorysmithapp#674), and nothing else lives there. It has its own `cdk bootstrap`, with the default qualifier, its own GitHub OIDC provider, declared by `MemorysmithChatStagingGithubDelivery` with the delivery role, and its own hosted zone, `chat.stg.memorysmith.app` (`Z06912272TWHWGY4RS3AP`), created by hand in the account on 2026-12-14 and referenced by id, which MemorySmith staging's zone `stg.memorysmith.app` delegates to with an `NS` record written by `memorysmithapp`. The hosting writes its certificate's validation and its records `A` and `AAAA` at the apex of that zone, and the chat writes nothing in a zone of MemorySmith's (#31). It answered from that account on 2026-12-14, after the first run of *Staging* there, whose smoke passed, and its sign-in sent the browser to MemorySmith staging's Cognito with the token client of `cdk.json` (*observed*).
- *Production* is named in `364362227104`, MemorySmith's production account, with MemorySmith's zone `memorysmith.app`; none of the chat's stacks is deployed there since 2026-12-14, when the stacks of the chat's former staging, its budgets and its delivery roles were destroyed in it (#31).

A new account asks AWS for what it lacks, and the chat's staging account asked on 2026-12-14 (*observed*): Lambda's concurrent executions, 10 in a new account, to 1000, as MemorySmith's functional suite needed, granted on 2026-12-15, when the account's setting read 1000 concurrent and 1000 unreserved (*observed*); and Bedrock's quotas, lower in a new account than in an older one (Anthropic Claude Haiku 4.5, 10 requests a minute across regions against 50), which AWS raises with the account's use and refuses to have asked below their default. The chat sends no e-mail, so it asks for no SES production access. Its bill is its account's, read in the organization's management account: a member account is refused Budgets and Cost Explorer (*observed* on 2026-12-14).

**Amazon Bedrock.** The catalog of `src/domain/catalog.ts` names the models a subscription may be entitled to, each with the price per million tokens the AWS Price List API gave for `us-east-1` on 2026-12-08 (*observed*): Amazon Nova Micro, Lite and Pro, Amazon Nova 2 Lite and OpenAI gpt-oss-120b, which answered a call with tools through an application inference profile on 2026-12-08 (*observed*), and Anthropic Claude Haiku 4.5, Sonnet 5.5 and Opus 5.5, which the account cannot call yet: Haiku 4.5 answers that the use case of the account was not submitted, and Sonnet 5.5 and Opus 5.5 that they are not available to the account (*observed* on 2026-12-08). A call to them is shown as a model not enabled until the owner enables them in the console of Bedrock.

**MemorySmith.** Each environment knows the origin of the MemorySmith of the same name ([INV-06](#inv-06-each-environment-reaches-only-the-memorysmith-of-the-same-name)): the page links to it, `/api/health` names it, and a deploy reads its public surfaces — `/config.json`, the API's `/health` and the connector's OAuth challenge — before it changes anything ([INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving)). Both environments answered them on 2026-12-08, and the first delivery of staging passed its guard (*observed*: the custom resource logged `SUCCESS` on `Create`).

Each environment also pairs with MemorySmith's MCP server of the same host, `mcp.<host>`, and with the Cognito user pool and the client its tokens are issued for, all in `cdk.json` ([ADR-007](#adr-007-sign-in-as-a-connector-of-memorysmith)). The MCP server publishes its OAuth metadata with `client_id_metadata_document_supported` and accepts any HTTPS client identifier whose document names it (*observed* on 2026-12-08, in `memorysmithapp`'s proxy and at `https://mcp.stg.memorysmith.app/.well-known/oauth-authorization-server`), so the chat needs no change in MemorySmith to sign people in: on 2026-12-08 the server of staging answered the chat's `/authorize` by sending the browser to its Cognito sign-in (*observed*). From the server the chat uses `initialize`, `tools/list` and `tools/call` over HTTP, with the person's token. From MemorySmith's API of the same host, `api.<host>`, which the infrastructure derives and hands the function as `MEMORYSMITH_API_ORIGIN`, the chat reads only `GET /access/session`, with the same token: MemorySmith refuses a token of its connector every write to the account and answers its reads (*observed* in `memorysmithapp`'s `accountRefusal`). `/api/me` passes on the person's name and the source of their face, `gravatar`, `initials` or `upload`, and the picture as a data URL only when it is PNG, JPEG or WebP (`src/auth/profile.ts`); an identity provider's photo is one of those uploads, kept by MemorySmith at sign-in. A session that does not answer in three seconds, or refuses, gives no profile, and the page draws the Gravatar. The page computes the Gravatar address and asks Gravatar for a display name itself, as MemorySmith's page does; the chat keeps none of it (RN-AUTH-004). `pnpm tools` reads MemorySmith's user pool with `ListUsers` to find the account of an address.

**Stack:** TypeScript 5.7, React 19 with Vite 6 and i18next; Hono 4 on Lambda, `jose` for tokens and the AWS SDK for JavaScript v3; AWS CDK 2; `tsx` for `pnpm tools`; Vitest; pnpm 12 and Node.js 24.

**GitHub.**

- *Rulesets, branch protection and settings:* the ruleset `main` and the branch protection of `main` of [INV-03](#inv-03-main-changes-only-through-a-pull-request), the write of the organization's teams `maintainers` and `contributors` on the repository, and the description, topics, merge options, wiki and discussions and private vulnerability reporting, all through the REST API by `scripts/setup-repo.sh` with the `gh` of an administrator.
- *Teams:* the organization's teams `maintainers` (who merges to `main`, today the owner alone) and `contributors` (branches, issues and pull requests), each with write on its repositories (*declared* by the owner). The script requires both teams to exist and gives each write, leaving a higher role as it is; it does not create teams or change their members.
- *Security advisories:* the repository's draft private Security Advisories, where a security finding is registered ([`SDLC.md` §2.1](SDLC.md#21-security-findings)), and its private vulnerability reporting, through which a report from outside opens one, turned on by `scripts/setup-repo.sh` (#32). The team `contributors` holds the organization role *Security manager* (*observed* through the API on 2026-12-16), so it reads every draft.
- *Issues and milestones:* GitHub's blank issue, its default labels and the product label families a repository declares in [`SDLC.md` §2](SDLC.md#2-issues-and-milestones); a milestone per version, closed by the workflow *Release* once the version is released.
- *Actions:* the workflows *Quality*, *Staging* and *Release* on `ubuntu-latest`, with Node 24 from `actions/setup-node` and the pnpm of `packageManager` through Corepack, and `aws-actions/configure-aws-credentials` for the delivering jobs. Nothing they run installs a system package, so the label is left to follow GitHub's images.
- *Environments:* `staging` and `production`, each with the variable `AWS_ROLE_ARN`, the output `RoleArn` of the stack `MemorysmithChat{Staging|Production}GithubDelivery` of the same name, in that environment's account; the subject of a run's OIDC token names its environment, which is what each role trusts ([ADR-005](#adr-005-delivery-roles-per-environment-and-the-budgets-deployed-by-hand), [ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own)).

**npm.** Any package a repository of the organisation publishes uses the scope `@memorysmithapp`. The npm organisation `memorysmithapp` exists since 2026-10-12, which reserves the scope, and is on the **free plan, which publishes public packages only**; a private package would need the paid Teams plan (*declared* by the owner). No npm token exists (*declared*). Therefore, in the `package.json` of every repository of the organisation:

- **A package published under `@memorysmithapp` declares `"publishConfig": { "access": "public" }`.** npm publishes a scoped package as *restricted* by default, and on the free plan that publish fails with `402 Payment Required`; written in `package.json`, the access does not depend on somebody remembering `--access public`.
- **A package never meant to be published declares `"private": true`**, which stops `npm publish` whatever the plan. The root `package.json` of this repository is one.
- **Publishing from CI goes through npm *trusted publishing* from GitHub Actions (OIDC)**, with no stored token, set up by the repository that first publishes, in an issue of its own.

## 5. Operation

*Instruction: what runs, where, with which permissions and secrets.*

**Quality** (`.github/workflows/quality.yml`) runs on every pull request and every push to `main` or to a `release/` branch, with `contents: read`, no secret and no AWS credential: `scripts/quality.mjs` and its tests, then `pnpm install --frozen-lockfile`, the type checks and the tests of every project, the build of the page and the synthesis of every stack, which bundles the function. It reads the branch from `GITHUB_HEAD_REF` or `GITHUB_REF_NAME` for check 1.

**Staging** (`.github/workflows/staging.yml`) runs by hand, on the branch chosen, one run at a time (`concurrency: deliver-staging`), in the GitHub environment `staging`: it checks that MemorySmith staging is serving ([INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving)), builds the page, assumes `memorysmith-chat-github-staging` through OIDC, deploys `MemorysmithChatStagingData`, `MemorysmithChatStagingApi`, `MemorysmithChatStagingHosting` and `MemorysmithChatStagingRelease` with the commit of the run, and closes with the smoke. It is dispatched only on the owner's go-ahead ([`SDLC.md` §8](SDLC.md#8-tests-and-review)).

**Release** (`.github/workflows/release.yml`) runs on every push to `main`, and by hand only on a tag. Its job *Decide* runs `scripts/release.mjs`; when the decision is anything but nothing, *Deliver production*, in the GitHub environment `production`, checks that MemorySmith production is serving, builds the page, assumes `memorysmith-chat-github-production`, deploys the four stacks of production and runs the smoke; only then does *Release* write the tag and the GitHub Release and close the milestone, with `contents: write` and `issues: write` for the workflow's own `GITHUB_TOKEN`. It pushes the tag with git, as `github-actions[bot]`, reads whether a Release exists and creates it with `gh`, and closes the milestone through the REST API with `gh` in `scripts/close-milestone.mjs`. A tag pushed with that token starts no other workflow.

**What a delivery deploys.** The four stacks of an environment, by name: `…Data` (the tables `Sessions`, `Subscriptions` and `Data`, on demand, and the attachments bucket, which accepts a POST only from the chat's origin; in production the tables and the bucket are kept when the stack is deleted, and the tables have point-in-time recovery and deletion protection; in staging they go with the stack, and the sessions everywhere), `…Api` (the guard of [INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving), the guardrail and its version, an application inference profile per model of the catalog, then the function, its URL and their log groups), `…Hosting` (the bucket, the distribution, the certificate, the records `A` and `AAAA` of the chat's host, the Origin Access Controls and the permissions that let only the distribution invoke the function) and `…Release` (the build and `/config.json` published into the bucket, the distribution invalidated). The version is the root `package.json`'s and the commit arrives as `-c commit=…`; both are tags of those stacks (`app:version`, `deploy:sha`), beside `app:project` = `memorysmith-chat` and `app:environment`.

**The smoke** (`pnpm -C memorysmithapp-chat-infra smoke --environment <name> --commit <sha>`) reads `https://<host>/config.json`, `https://<host>/api/health` and `https://<host>/api/oauth/client.json` and passes when the first two name the environment, the version, the commit and the MemorySmith of `cdk.json`, the API carries the header `x-memorysmith-chat-version`, and the client metadata document names its own URL as the client; it asks again for up to five minutes while CloudFront drops the previous entry document.

**Bringing up the account of an environment**, once, by hand, with the owner supervising each step, from a workstation with administrator credentials of that account, which a person reaches through IAM Identity Center, never by a run ([ADR-005](#adr-005-delivery-roles-per-environment-and-the-budgets-deployed-by-hand), [ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own)):

1. Create the environment's hosted zone by hand in its account, write its id in `cdk.json`, and give its four name servers to `memorysmithapp`, whose repository writes the delegation.
2. Ask AWS for what a new account lacks ([§4](#4-integrations)), and grant in Bedrock the models of the catalog that ask for it.
3. Bootstrap the account with the default qualifier: `pnpm -C memorysmithapp-chat-infra exec cdk bootstrap aws://<account>/us-east-1`.
4. Deploy the environment's delivery stack, which declares the account's GitHub OIDC provider and the role `memorysmith-chat-github-<environment>`: `pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChat<Environment>GithubDelivery`.
5. Set its output `RoleArn` as the variable `AWS_ROLE_ARN` of the GitHub environment of the same name.

Then the workflow of the environment delivers it. Staging's account was bootstrapped on 2026-12-14 (bootstrap version 33) and `MemorysmithChatStagingGithubDelivery` deployed the same day, its role trusting only the `sub` of this repository's environment `staging` (*observed* with `aws iam get-role`, #31).

**The budgets** are deployed by hand too, whenever they change, in the account of production:

```sh
pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatBudgets --parameters AlarmEmail=<address>
```

It writes the budgets `memorysmith-chat-monthly` (US$ 20 a month, the whole chat) and `memorysmith-chat-staging-monthly` (US$ 5, its staging), alerting at 80% and 100% actual and 100% forecast, and 100% actual and forecast; CloudFormation keeps the address for the deploys that follow, and the repository, which is public, never holds it. It was deployed on 2026-12-08 and the budgets read back with their limits and filters (*observed*), and destroyed on 2026-12-14 with the chat's other stacks in that account (#31).

**The owner's commands**, from the root, with the credentials of the environment's account, against the `…Data` stack of the environment named, which they find by its outputs; MemorySmith's user pool is read with the profile `--memorysmith-profile <name>` names when it lives in another account, as staging's does:

```sh
pnpm tools models
pnpm tools onboard --environment <staging|production> --email <address> --status <trial|active> \
  --models <id,…> --storage <size> --usage <US$ a month> [--subagent-depth <n>] [--subagent-concurrency <n>]
pnpm tools subscription set --environment <name> --email <address> [--status …] [--models …] [--storage …] [--usage …] …
pnpm tools report subscriptions --environment <name>
pnpm tools report usage --environment <name> [--month YYYY-MM]
```

`models` lists the catalog and needs no environment. `onboard` finds the MemorySmith account of the address in the environment's user pool, which exists once the person signed in to that MemorySmith, and writes its subscription; it names everything a subscription grants, and gives subagents depth 1 and two at once unless told otherwise. `subscription set` changes only what it names. The reports read keys and counters, never a conversation.

`scripts/setup-repo.sh` runs on a person's machine, once when the repository is created and again whenever its settings drift, with the permissions of the administrator whose `gh` it uses; it needs no token of its own. It refuses a repository not owned by an organization, an organization without the team `maintainers` or `contributors`, and a repository whose default branch has no commit yet, since a branch protection names an existing branch. It does not create the GitHub environments, which are created once, by hand, with their variable.

## 6. Architecture decision records

*Instruction: the decisions behind the architecture, one record each, in the format below.*

Each record has an identifier, never reused; its context, decision, rationale and consequences; its date, status and **origin**. A decision that changes keeps its old record, marked *Superseded by ADR-NNN*, and a new record states the new decision.


### ADR-001 The stack and the layout of MemorySmith, in a workspace of three projects

- **Context:** the chat is a frontend, a backend and the infrastructure that delivers them (#5), built by the same owner and agents as `memorysmithapp` and `memorysmithapp-site`, which already deliver to the same account.
- **Decision:** one pnpm workspace with `memorysmithapp-chat-frontend` (React 19, Vite, i18next with `en_US` and `pt_BR`), `memorysmithapp-chat-backend/apps/*` (Hono on Lambda, Node.js 24, TypeScript) and `memorysmithapp-chat-infra` (AWS CDK 2, Vitest), in the stack and the shape of `memorysmithapp`'s, with the direction between them checked by `pnpm run quality` (INV-07). A library joins a project when the code that needs it does, not before: React Router, TanStack Query and Zod are not in yet.
- **Rationale:** the same stack means the same knowledge, the same tests and the same delivery patterns across the organization's repositories; the infrastructure, the hosting and the release copy `memorysmithapp-site`'s, which already deliver a page in this account.
- **Consequences:** the tools `memorysmithapp` keeps under `tools/` have no counterpart here: the chat has no command that operates it, and the folder exists once one does.
- **Date:** 2026-12-08. **Status:** Accepted; its count of projects and its consequence on the tools superseded by [ADR-014](#adr-014-the-owners-command-line-a-fourth-project). **Origin:** #5, declared by the owner in #4.

### ADR-002 The account and the zones of MemorySmith, with stacks and names of the chat's own

- **Context:** the owner declared that the chat is delivered to the same AWS account as MemorySmith and its website (#4), under `chat.memorysmith.app` and `chat.stg.memorysmith.app`.
- **Decision:** the stacks are named `MemorysmithChat{Staging|Production}{Data|Api|Hosting|Release}` and `MemorysmithChat{GithubDelivery|Budgets}`, the names the chat fixes start with `memorysmith-chat-`, and every stack is tagged `app:project` = `memorysmith-chat`. The records of the chat's hosts are written in MemorySmith's zones, as records of the chat's hosting stacks; the chat creates no zone, no OIDC provider and no bootstrap.
- **Rationale:** a prefix of its own keeps every delivery of the chat away from the stacks of `memorysmithapp` (`Memorysmith{Production|Staging}…`) and `memorysmithapp-site` (`MemorysmithSite…`), and the project tag keeps its cost apart on the bill, as `memorysmith-site` does for the website. `test/isolation.test.ts` holds the names, the records and what the chat does not create.
- **Consequences:** the chat depends on what MemorySmith created in the account (the zones, the OIDC provider, the bootstrap), and a change there is an issue of `memorysmithapp`. The cost of the chat also counts in the account budget `memorysmith-account-monthly` that `memorysmithapp` declares, and its staging in `memorysmith-staging-monthly`, which reads `app:environment` alone.
- **Date:** 2026-12-08. **Status:** Accepted; its account, and the zones, the OIDC provider and the bootstrap of MemorySmith it relies on, superseded for staging by [ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own). **Origin:** #5.

### ADR-003 Each environment reaches only the MemorySmith of the same name

- **Context:** staging of MemorySmith is disposable and rebuilt, and production holds the people's notebooks (*observed* in the MemorySmith staging server's instructions). The owner declared that the staging of the chat points to the staging of MemorySmith and its production to production (#4).
- **Decision:** the origin of the MemorySmith of an environment is one field of `cdk.json`, validated against the environment's name when the app is synthesized, and the only place the function and the page learn it from (INV-06).
- **Rationale:** a staging that reached production would write into people's notebooks from code nobody released; holding the pairing in one validated field makes that a synthesis error rather than a review to remember.
- **Consequences:** a host of MemorySmith the chat calls is read from the `/config.json` that origin publishes (`apiOrigin`, `connectorOrigin`), and accepted only under the origin's own host, never written beside it.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5, declared by the owner in #4.

### ADR-004 The page and the API on one host, the API a function URL behind the distribution

- **Context:** the chat streams a model's answer as it is written (#9), and its page calls its API from the browser.
- **Decision:** one CloudFront distribution per environment serves the page from S3 and sends `/api/*` to a Lambda function URL with `AWS_IAM` auth and the `RESPONSE_STREAM` invoke mode, through an Origin Access Control, with caching disabled and every viewer header but `Host` forwarded. The function serves its routes under `/api` through Hono's `streamHandle`.
- **Rationale:** a function URL streams a response, which an HTTP API of API Gateway does not; one host means no CORS and one certificate; the Origin Access Control means only the distribution can invoke the function.
- **Consequences:** a request with a body (`POST`, `PUT`) through an Origin Access Control to a function URL must carry the header `x-amz-content-sha256` with the SHA-256 of the body which the page computes for every such request: on staging, on 2026-12-08, a `POST` with it was answered by the function and one without it refused by the signature check (*observed*). A route of the API is never cached by the distribution.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5.

### ADR-005 Delivery roles per environment, and the budgets, deployed by hand

- **Context:** the workflows deliver through GitHub OIDC with no stored key, as MemorySmith's do; the owner set the chat's budgets at US$ 20 a month for the whole chat and US$ 5 for its staging, alerting the address MemorySmith's alarms use, which the public repository must not hold.
- **Decision:** the stack `MemorysmithChatGithubDelivery` declares one role per environment, each assumed only by a run of this repository in the GitHub environment of that name and allowed only to assume the roles of `cdk bootstrap`; the stack `MemorysmithChatBudgets` declares the two budgets, filtered by `app:project` and, for staging, `app:environment`, with the address as the CloudFormation parameter `AlarmEmail`. Both are deployed by hand, never by a run.
- **Rationale:** a role per environment keeps a run of staging, which any branch can start, from the role of production; deploying the roles by hand keeps any run from changing what a run may do; a parameter keeps the address in the account, not in the repository, without a GitHub variable a run would need.
- **Consequences:** a change to a role or a budget reaches AWS only when somebody deploys it by hand, and the GitHub environments and their variables are created by hand, once.
- **Date:** 2026-12-08. **Status:** Accepted; its one stack of delivery roles for both environments superseded by [ADR-021](#adr-021-each-environment-of-the-chat-lives-in-an-aws-account-of-its-own), which gives each environment's account a stack of its own. **Origin:** #5.

### ADR-006 A deploy is guarded by the MemorySmith it pairs with

- **Context:** the chat is useless, and its later features would write nowhere, in an environment whose MemorySmith is not deployed; the owner asked that the chat's infrastructure refuse to deploy there (#5).
- **Decision:** a Lambda-backed custom resource in the API stack checks the public surfaces of the MemorySmith of the environment on every create and every update to another commit, and fails the deploy when they do not answer for that environment; the workflows run the same check as a preflight. The check reads only what MemorySmith already publishes, and its smoke already reads: `/config.json`, `/health` and the challenge of `/mcp`.
- **Rationale:** a check inside CloudFormation holds for every path to a deploy, a hand `cdk deploy` included, which a step of a workflow alone does not; the preflight gives the same answer before anything is uploaded. Reading MemorySmith's stacks with CloudFormation was rejected: the delivery roles may only assume the roles of `cdk bootstrap`, and a stack existing is not a stack serving. Importing an export of MemorySmith's stacks was rejected: an export in use blocks the stack that declares it, so the chat would hold back MemorySmith's own deliveries.
- **Consequences:** a deploy of the chat fails while its MemorySmith is down or being replaced, and is run again once it serves; a redeploy of the same commit changes nothing and does not check again. A first deploy that fails leaves the API stack in `ROLLBACK_COMPLETE`, which the next `cdk deploy` deletes before it creates it again. The guard costs one function and its log group, run once per deploy.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5, asked by the owner.

### ADR-007 Sign in as a connector of MemorySmith

- **Context:** the chat needs to know who a person is and to call MemorySmith's MCP server as them (#6). MemorySmith's accounts live in a Cognito user pool per environment, behind its MCP server's OAuth endpoints, which accept any client that publishes a client metadata document (*observed*).
- **Decision:** the chat is a connector of the MCP server of its environment: its client identifier is the URL of its own document, `https://<host>/api/oauth/client.json`, and its redirect `https://<host>/api/auth/callback`. `/api/auth/sign-in` sends the browser to the server's `/authorize` with PKCE and a state held in an HttpOnly cookie and, hashed, in the sessions table for ten minutes; the callback exchanges the code at the server's `/token`. The access token is verified against the user pool's keys, its issuer, `token_use` = `access` and the client the server issues for; it names the person, their address and their MemorySmith subscription. The tokens stay in the sessions table, keyed by the hash of a random secret the browser holds in the HttpOnly, `Secure`, `SameSite=Lax` cookie `__Host-chat-session`, for 30 days; an access token about to expire is refreshed at the server's `/token`. The API also accepts the access token as a bearer. A request that changes something carries the header `x-memorysmith-chat: 1`, which another site cannot send without the chat's consent.
- **Rationale:** a connector reaches the MCP server with the token it holds, so one sign-in serves both the chat and its tools, and MemorySmith records the chat as the connector that wrote a note; registering a client in Cognito would need a change in MemorySmith and a secret. Keeping the tokens out of the browser leaves a script of the page nothing to steal.
- **Consequences:** the environment's MCP server, user pool and client are in `cdk.json`, validated against the host of its MemorySmith ([INV-06](#inv-06-each-environment-reaches-only-the-memorysmith-of-the-same-name)), so a token of the other environment has another issuer and is refused. A person authorizes the chat in MemorySmith on their first sign-in. That `whoami` names the chat as the connector is **To confirm** on staging, with a person signed in.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #6.

### ADR-008 The data of a subscription in DynamoDB and S3, under its key

- **Context:** each person keeps conversations, projects, attachments and teams, within a storage quota (#7, #8), and the owner grants subscriptions from the command line.
- **Decision:** three tables of the `…Data` stack, each with a partition key `pk` and a sort key `sk`, on demand: `Sessions`; `Subscriptions`, one item per MemorySmith account (`PERSON#<id>`), which the API only reads and `pnpm tools` writes; and `Data`, where every item of a subscription is under `SUB#<id>`: its projects, conversations, teams (`TEAM#<id>`) and attachments under the subscription's own key, the messages of a conversation under `SUB#<id>#CONV#<conversation>`, its usage and its calls under `SUB#<id>#USAGE#<month>` and `SUB#<id>#CALLS#<month>`, and the counter of its storage. The bytes of an attachment are an object `<subscription>/<attachment>` of the attachments bucket. An upload takes its room first, by a conditional add on the storage counter that fails past the quota, then the API signs a presigned POST whose policy allows exactly the declared size, and the browser sends the bytes straight to S3; `/complete` checks the object's size. An upload that does not finish in 15 minutes is swept, giving its room back.
- **Rationale:** one table keyed by subscription makes every read of a person's data one query on their key ([INV-09](#inv-09-every-key-of-the-data-starts-with-the-subscription)); the room taken before the upload means no byte past the quota is ever stored; the presigned POST keeps files out of the function, whose request through CloudFront is limited in size.
- **Consequences:** the storage counted is the bytes the chat stores, not the size of the items DynamoDB bills. The function may read and write every key of the table, so the isolation of subscriptions is the code's ([INV-09](#inv-09-every-key-of-the-data-starts-with-the-subscription)). Production keeps its tables and bucket when its stack is deleted.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #7, #8.

### ADR-009 A client of the MCP server of its own, with the person's token

- **Context:** the model is given MemorySmith's tools (#10), and a conversation opens inside a notebook and a profile (#11). Guidance, profiles and skills are MemorySmith's ([`PRD.md` §4](PRD.md#4-principles)).
- **Decision:** at the start of every run the API opens the MCP server with the person's access token (`initialize`, then every page of `tools/list`), and offers the tools as Converse tools; a call is `tools/call`, whose error is the tool's result. It then reads the context in the order of RN-CTX-001 — the server's instructions, `whoami`, and for each notebook of the conversation `get_notebook_context`, `get_template` and `get_agent_profile` ([ADR-015](#adr-015-a-conversations-notebooks-hold-its-tool-calls-by-what-the-server-declares)) — and keeps none of it: the result of a tool that returns guidance, a profile or a skill is stored in the history as a note that it was read. A tool result past 100,000 characters is cut. A run is stopped by an item of the data table the run reads before every model or tool call, and by the browser closing the stream.
- **Rationale:** the person's token makes every tool call MemorySmith's own authorization, so the chat cannot reach what the person cannot; reading at every run lets a change in MemorySmith reach the next message with no change to the chat. A library of MCP was not taken: the server's protocol over HTTP is three methods.
- **Consequences:** every run costs the reading of the context before the model starts; a tool the server adds is offered with no change to the chat; a token MemorySmith refuses ends the run with a message to sign in again.
- **Date:** 2026-12-08. **Status:** Accepted; how a run is stopped superseded by ADR-020. **Origin:** #10, #11.

### ADR-010 One guardrail per environment, on every call

- **Context:** every model call is governed, whatever the model ([`PRD.md` §4](PRD.md#4-principles), #12).
- **Decision:** the API stack declares the guardrail `memorysmith-chat-<environment>`, with content filters at medium strength in both directions for hate, insults, sexual content, violence and misconduct, and prompt attacks at high strength on the input, and a version named by a hash of its policy, so a change of policy is a new version the function is given. Every `ConverseStream` carries it, with its trace and synchronous streaming; the person's message of the run is sent as guarded content, so the prompt-attack filter assesses it and not the context read from MemorySmith. An intervention ends the run with the guardrail's message, kept in the conversation and shown as the guardrail's. Its cost, US$ 0.00015 a priced unit of the trace, counts in the usage.
- **Rationale:** a guardrail declared by the stack is the same for every model and every subagent; guarding only the person's message keeps MemorySmith's instructions, which tell the model what to do, from reading as an attack.
- **Consequences:** [INV-10](#inv-10-every-model-call-carries-the-guardrail); synchronous streaming delays the text by the guardrail's assessment of each chunk.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #12.

### ADR-011 An application inference profile per model and environment

- **Context:** the cost of the chat is read on the bill by its tags (ADR-002), and a model is called by its identifier or by an inference profile.
- **Decision:** the API stack declares an application inference profile `memorysmith-chat-<environment>-<model>` for every model of the catalog, copied from the cross-region profile `us.…` where the model has one and from the foundation model otherwise, tagged like the stack; the function receives their ARNs in `MODEL_PROFILES` and may invoke only them, their sources and the foundation models behind them.
- **Rationale:** Bedrock tags the cost of a call with the tags of the application inference profile it went through, so the bill splits the chat's calls by environment and from those of MemorySmith; the profile also fixes which models the function may call.
- **Consequences:** a model added to the catalog is a profile added to both environments by a delivery. A profile can be created for a model the account cannot call yet (*observed* on 2026-12-08). The estimate of RN-USE-001 was compared once with Cost Explorer on staging (*observed* on 2026-12-09): for the two calls Cost Explorer had billed by then, of Nova Micro and gpt-oss-120b, the tokens of each usage type and the cost, the model's and the guardrail's, are the ones the chat recorded, the difference under US$ 0.000001; the cache write of Nova is billed US$ 0, as the catalog prices it. Cost Explorer also bills under `app:project` = `memorysmith-chat` a call of Nova Lite the chat did not make, a check of its profile with the AWS CLI, so the bill counts what goes through a profile, not only the chat's calls; and a call reaches the bill about a day after it is made.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #13.

### ADR-012 Agent definitions are the chat's, profiles are MemorySmith's

- **Context:** a notebook's agent profile declares limits the MCP server enforces none of (*observed*, [`PRD.md` §1](PRD.md#1-problem)), and the owner asked that the chat enforce a policy for agents (#14).
- **Decision:** an agent definition is an item of the subscription's data: a name, a description, optionally a profile of MemorySmith named by its notebook and name, the models it runs on, the MemorySmith tools it may call or all, a budget per conversation or none, and a subagent policy. The API refuses a definition wider than the subscription. A conversation under it reads the profile from MemorySmith at every run, is offered only the allowed tools, has any other call answered with a tool error, runs only on its models, and stops when its cost reaches the budget; the policy is a section of the system prompt and of the conversation's settings.
- **Rationale:** the profile stays MemorySmith's, read and never copied; the policy is the part the chat can enforce, since it chooses the model, offers the tools and meters the cost.
- **Consequences:** a definition's profile that MemorySmith no longer has is read as an error in the context, not refused when the definition is saved. Deleting a definition leaves its conversations unable to run.
- **Date:** 2026-12-08. **Status:** Superseded by ADR-016. **Origin:** #14.

### ADR-013 Subagents are a tool of the model, bounded by the root policy

- **Context:** a task may delegate parts to agents on other models (#15), and nothing should let a delegation escape the subscription's quota or the agent's policy.
- **Decision:** a conversation's agent whose policy names subagents is offered the tool `delegate_to_agent {agent, task, model?}`, whose agents are those its policy names. A delegation runs in the same run as a level of its own: the target's profile and policy as its context, its tools, at most 15 model calls, its answer returned as the tool's result. The root agent's policy bounds the whole run: its depth and the number started in one turn, each capped by the subscription's, and one budget shared by every subagent of the run; a delegator's own policy names whom it may delegate to. A refused delegation is a tool error, and the delegations of one turn run at once.
- **Rationale:** a tool is how a model on Converse asks for anything, so delegation needs no new protocol; holding the bounds at the root keeps a chain of agents from adding up limits each one would grant itself.
- **Consequences:** the subagents of a run share its stream, which shows each delegation nested with its own calls and cost; a subagent's messages are not stored apart from the tool's result.
- **Date:** 2026-12-08. **Status:** Superseded by ADR-016. **Origin:** #15.

### ADR-014 The owner's command line, a fourth project

- **Context:** the owner grants subscriptions and reads usage from the command line, as `memorysmithapp` does with `pnpm tools onboard` (#7, #13).
- **Decision:** `memorysmithapp-chat-tools`, run by `pnpm tools` at the root with `tsx`, from a workstation with the account's credentials, reaching DynamoDB, CloudFormation (the outputs of the environment's `…Data` stack) and MemorySmith's user pool. It imports the backend's catalog and stores, so the keys it writes are the API's own ([INV-07](#inv-07-the-projects-reference-each-other-in-one-direction), [INV-09](#inv-09-every-key-of-the-data-starts-with-the-subscription)).
- **Rationale:** a project of its own keeps the owner's credentials and commands out of the function, and importing the backend keeps one definition of a subscription and its keys.
- **Consequences:** a subscription changes only from a workstation with administrator credentials, never from the chat; the tools are not delivered.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #7, #13.

### ADR-015 A conversation's notebooks hold its tool calls, by what the server declares

- **Context:** a conversation works in one notebook and consults others, and the owner asked that it write only in the one it works in (#21); the MCP server reaches every notebook the person reaches.
- **Decision:** a conversation keeps a main notebook and auxiliary notebooks. A run reads, for each of them, `get_notebook_context`, `get_template` for every folder its context lists with `has TEMPLATE.md`, and the profiles: the main notebook's chosen one with `get_agent_profile`, an auxiliary notebook's with `list_agent_profiles` and `get_agent_profile`, at most four, all at once, before the run's first call. Before a MemorySmith tool is called, the chat reads its `notebook` and `notebooks` arguments: a tool the server declares `readOnlyHint: true` may name the main or an auxiliary notebook, any other only the main one, and a write that names none and creates a notebook is refused; a refusal is the tool's error. The API checks with `list_notebooks` that the person reaches each notebook chosen, and that the main one is not shared as `reader`.
- **Rationale:** the server's annotations are what it declares of each tool, so a tool it adds is held without a change to the chat; the arguments are where every tool of the server names its notebook (*observed* in its catalog on 2026-12-09: every write but `finish_work`, `finish_file_upload`, `discard_file_upload` and the creation of a notebook names one).
- **Consequences:** a write the server serves without naming a notebook and without the annotation passes the check, held only by the Work session MemorySmith opened for the main notebook; a conversation with no notebook is held to none, as before.
- **Date:** 2026-12-09. **Status:** Accepted. **Origin:** #19, #21.

### ADR-016 A team of MemorySmith's profiles answers a conversation, in place of an agent definition

- **Context:** an agent definition of ADR-012 had a name and a description of its own beside a MemorySmith profile that already has both, and the owner found two agents, each named and described, confusing (#28). The owner chose, on the design canvas, one agent or a team.
- **Decision:** a conversation is answered by one agent or by a team.
  - **One agent** is a profile of its main notebook, or the default assistant, on a model: `profile` and `model` of the conversation, as before.
  - **A team** is an item of the subscription's data under `TEAM#<id>` (`src/domain/teams.ts`): a name, a lead that is a profile or the default assistant on one model, members that are profiles each on one model and named once, the tools it may call or all, a budget per conversation or none, and the depth, concurrency and budget of its delegations. It has no description.
  - **A conversation under a team** (`teamId`) runs on the lead's model and as the lead's profile in that profile's notebook. Changing its model to another is refused.
  - **The tool `delegate_to_agent {agent, task}`** names the members a level may reach, the lead all of them, a member the others. It describes each member with its profile's description, read with `list_agent_profiles` once a run.
  - **A member** runs as a level of its own on its model, with its profile's notebook as the context it reads. A tool that only reads may also name that notebook (RN-NBK-003).
  - **The team's limits** bound the whole run, each capped by the subscription's, as in ADR-013.
  - **The API** serves `/api/teams` in place of `/api/agents`.
- **Rationale:**
  - What an agent is for is MemorySmith's to say, so the chat keeps only what it enforces: who runs on which model, and within which limits.
  - A team holding its members inline makes "who does what" one object to read and to show.
- **Consequences:**
  - Agent definitions kept under `AGENT#` before this record are no longer read. A conversation that named one, by `agentId`, is answered by one agent.
  - A member's profile that MemorySmith no longer has reads as an error in its context, not refused when the team is saved.
  - Deleting a team leaves its conversations unable to run until another is chosen.
- **Date:** 2026-12-09. **Status:** Superseded by ADR-017. **Origin:** #28.

### ADR-017 A team is the models a conversation's agent delegates to, independent of its notebooks and profile

- **Context:** under ADR-016 a team named a lead and members, each a profile of a notebook on a model, and choosing it fixed the conversation's main notebook, profile and model. The owner, checking it on staging, found no reason to tie a team to a notebook or a profile: they are independent of it (#28).
- **Decision:**
  - **A conversation chooses its own** notebooks, agent (a profile of its main notebook, or the default assistant) and model, each on its own, whatever its team (`teamId`).
  - **A team** is an item under `TEAM#<id>` (`src/domain/teams.ts`): a name, the models it delegates to, one to eight, each once, the tools the conversation may call or all, a budget per conversation or none, and the depth, concurrency and budget of its delegations. It names no notebook, no profile and no description.
  - **The tool `delegate_to_model {model, task}`** is offered to a conversation with a team, naming its models.
  - **A delegation** runs as a level of its own on the model named. It works as the conversation's agent: its system prompt is the conversation's context, read once a run, with a preamble of its own in place of the chat's. It is held to the conversation's notebooks.
  - **The team's limits** bound the whole run, each capped by the subscription's, as in ADR-013.
- **Rationale:**
  - What an agent is and which notebooks it works in are the conversation's choice, made in its settings; a team that also chose them made two places say the same thing.
  - Reusing the conversation's context makes a delegation cost no read of MemorySmith, and makes it work as the agent the person chose.
- **Consequences:**
  - Teams saved under ADR-016, with a lead and members, are no longer read: they are left out of the list, and a conversation that named one cannot run until another team, or none, is chosen.
  - A delegation cannot work as another profile than the conversation's.
  - Deleting a team leaves its conversations unable to run until another is chosen, or none.
- **Date:** 2026-12-09. **Status:** Superseded by ADR-018. **Origin:** #28.

### ADR-018 One agent or a team of a lead and executors answers a conversation, and the account keeps the defaults

- **Context:** under ADR-017 a team was only the models a conversation's agent delegated to, kept apart and chosen by name. The owner, checking it on staging, missed a model that leads and others that execute, and wanted the profiles of the notebooks to be specializations the lead hands its executors; and they wanted one page that sets what every new conversation starts with, the gear changing only its own conversation (#28).
- **Decision:**
  - **A conversation has one agent or a team** (`team`, kept with the conversation, `src/domain/teams.ts`). One agent is a profile of its main notebook, or the default assistant, on its model. A team is a lead, the conversation's model with no profile, and executors, one to eight models each once, with the tools, the budget per conversation and the limits of the delegations as before.
  - **The lead is told** each executor's strengths and price (`strengths` of the catalog, `src/run/context.ts`) and the profiles of the conversation's notebooks with their descriptions, read once a run with `list_agent_profiles`; a profile two notebooks share is named with its notebook.
  - **The tool `delegate_to_model {model, profile?, task}`** runs the executor on its model with a preamble of its own, the profile the lead chose read with `get_agent_profile`, and the conversation's context without the team's policy; it is held to the conversation's notebooks, and a Work session it opens names the profile when it is of the main notebook.
  - **The defaults** are one item of the subscription's data, `DEFAULTS`, served by `GET` and `PUT /api/defaults` and checked as a conversation's settings are; a new conversation starts from them and the body of its creation. The page's menu is *Chat*, *Settings* and *Usage*; *Settings* opens the gear over the defaults.
  - **Removed:** the items `TEAM#<id>`, `/api/teams` and the page *Teams*.
- **Rationale:**
  - A lead that sees what each executor does well and costs can choose the cheapest one able to do a part; profiles chosen per part let one conversation use several specializations.
  - A team kept with its conversation needs no name and no second page; the defaults say once what a team kept by name only repeated.
- **Consequences:**
  - Teams kept under ADR-016 and ADR-017 are no longer read, and a conversation that named one runs as one agent until a team is set in its gear.
  - Changing the defaults changes no conversation that exists.
- **Date:** 2026-12-09. **Status:** Accepted; the profile of one agent superseded by ADR-019. **Origin:** #28.

### ADR-019 The model chooses the agent profile for each task; no person chooses it

- **Context:** under ADR-018 the gear chose one agent's profile of the main notebook, while a team's lead already chose a profile for each executor. The owner, checking it on staging, read a profile as a specialization the model should choose by the task, from what the profile says, not a setting of the conversation (#28).
- **Decision:**
  - **No setting names a profile:** the field leaves a conversation's settings and the defaults, the API reads none in a body, and `/api/memorysmith/notebooks/:notebook/profiles` and the gear's profile combo are removed.
  - **One agent** is given the profiles of every notebook of the conversation in full, up to four of each (`MAX_REFERENCE_PROFILES`), and the section *Choose the profile* (`CHOOSE_PROFILE`, `src/run/context.ts`): for each task, the profile whose description and role fit it, saying which, named as the profile of that task's `begin_work` when it is of the main notebook.
  - **A team** is unchanged: its lead has the profiles as a list in its policy and gives one to each executor; neither has the profiles in full.
  - **The chat no longer adds a profile to a `begin_work`** of one agent; it still adds the one the lead gave an executor of the main notebook.
- **Rationale:** a conversation does many tasks, and the profile that fits one does not fit the next; the model reads the task and the profiles' descriptions, and one rule now holds for one agent and for a lead.
- **Consequences:**
  - A conversation kept with a profile keeps the field, which no run reads.
  - Every profile of the notebooks is read at each run of one agent, which costs more tokens than one profile did.
- **Date:** 2026-12-09. **Status:** Accepted. **Origin:** #28.

### ADR-020 A run reads its stop while a model writes, and keeps what the model wrote

- **Context:** under ADR-009 a run read the stop the person asked for only before its next model or tool call, and stopped when the browser closed the stream. Behind the distribution and the function URL, a closed stream does not reach the function: on staging the owner pressed *Stop* while a model wrote its analysis of an attachment, the page lost what it showed, and the run went on to the end of the answer (#8).
- **Decision:**
  - **While a model writes,** the run reads the item of its stop every second (`STOP_POLL_MS`, `src/run/loop.ts`) and aborts the call to the model as soon as it is set; it still reads it before every model or tool call. A MemorySmith tool call already sent is let finish.
  - **What the model wrote before the stop** is kept as its answer, marked `stopped`, and the run ends with the reason `stopped` and its `done` event.
  - **The page** asks the API to stop and keeps reading the stream until that `done`; it closes the stream itself only when the stop cannot be asked, or after 15 seconds.
- **Rationale:** the person's stop has to reach the function by the data table, the one path that does not depend on the stream; keeping what was written leaves the conversation as the person saw it.
- **Consequences:**
  - A run reads the table once a second while a model writes.
  - A call stopped before its end reports no usage, so its tokens are not metered.
- **Date:** 2026-12-10. **Status:** Accepted. **Origin:** #8, #10.

### ADR-021 Each environment of the chat lives in an AWS account of its own

- **Context:** the chat's stacks (its staging, its budgets, its delivery roles) ran in MemorySmith's production account, which is also the management account of its organization, and wrote their records in MemorySmith's zones. memorysmithapp/memorysmithapp#674 gives each workload and environment an account of its own in a new organization; the chat is one of them (#31). Its stacks there were destroyed on 2026-12-14, and the chat had never been delivered to production.
- **Decision:**
  - **One account per environment.** Staging lives in `861659142587`, the chat's staging account of the new organization; production gets an account of its own, created when the chat goes to production for the first time, in that release's cycle, and until then `cdk.json` names production as it did. `cdk.json` names the account of each environment, and every stack of an environment is deployed to it.
  - **Each account brings itself up:** its own `cdk bootstrap`, and a stack `MemorysmithChat<Environment>GithubDelivery` that declares the account's GitHub OIDC provider with the environment's delivery role, deployed by hand as ADR-005 decided.
  - **A zone of its own:** staging answers from `chat.stg.memorysmith.app`, a zone created by hand in its account and referenced by id, which MemorySmith staging's zone delegates to.
- **Rationale:** an account is the boundary IAM cannot cross by mistake: the bootstrap roles a delivery assumes can change anything in their account, so in MemorySmith's account a delivery of the chat could reach MemorySmith. An account per environment keeps a run of staging, which any branch can start, out of production's account altogether. With a zone of its own the chat writes no record where MemorySmith's live, and creating the zone by hand keeps it, and its name servers in the delegation, unchanged when a stack is destroyed and deployed again. The bill of each environment is its account.
- **Consequences:**
  - The chat's staging was offline from the destruction of its stacks until it answered from its account, which the owner accepted.
  - The delegation of `chat.stg` lives in `memorysmithapp`'s repository, which writes it from the zone's name servers.
  - A new account starts with nothing: its zone, its quotas, its model access in Bedrock, its bootstrap and its delivery role are brought up by hand, once ([§5](#5-operation)).
  - MemorySmith staging's user pool lives in MemorySmith's own staging account, so `pnpm tools` reads it with the profile `--memorysmith-profile` names, and the chat's tables with the credentials of its own account.
  - Until production has its account, a delivery of production has no role to assume, since the chat's stacks in MemorySmith's production account were destroyed.
  - The budgets of ADR-005 read the tags of MemorySmith's production account, where the chat's staging no longer lives; a member account is refused Budgets, so the cost of the chat's staging is its account's line of the bill in the organization's management account.
- **Date:** 2026-12-14. **Status:** Accepted. **Origin:** #31, decided by the owner.
