# Architecture

How `memorysmithapp-chat` is organised, and why: what it is made of, what enforces each invariant of [`AGENTS.md` §5](../AGENTS.md#5-invariants), what it integrates with, and the decisions behind it.

Claims carry their status when it is not obvious: *observed*, *declared*, *inferred*, and **To confirm** for what was not verified ([`PRD.md`](PRD.md)).

## 1. Overview

*Instruction: what the system is made of, and how the parts relate.*

The chat is three projects in one pnpm workspace — a frontend, a backend and the infrastructure that delivers them — deployed to the AWS account and the region of MemorySmith, `us-east-1`, as two environments, each paired with the MemorySmith environment of the same name ([ADR-002](#adr-002-the-account-and-the-zones-of-memorysmith-with-stacks-and-names-of-the-chats-own), [ADR-003](#adr-003-each-environment-reaches-only-the-memorysmith-of-the-same-name)):

| | staging | production |
|---|---|---|
| The chat | `chat.stg.memorysmith.app` | `chat.memorysmith.app` |
| The MemorySmith it reaches | `stg.memorysmith.app` | `memorysmith.app` |
| Zone its records are written in | `stg.memorysmith.app` | `memorysmith.app` |
| Delivered by | the workflow *Staging*, by hand | the workflow *Release*, on the merge of a cut version |

```
 person ── chat.<zone> (CloudFront) ─┬─ /*      ── S3 bucket of the page (Origin Access Control)
                                     └─ /api/*  ── Lambda function URL of the API (Origin Access Control,
                                                   AWS_IAM, RESPONSE_STREAM), never cached
```

One host serves both the page and the API, the API under `/api` ([ADR-004](#adr-004-the-page-and-the-api-on-one-host-the-api-a-function-url-behind-the-distribution)). The page is a single-page app, React 19 built by Vite, that reads at runtime from `/config.json` the environment, the version, the commit and the MemorySmith it pairs with. The API is one Lambda function on Node.js 24, a Hono app under `/api`, that learns the same four facts from its variables; today it answers only `/api/health`. Neither holds anything else: what a person will use the chat for is the scope of the milestone [`v0.1.0`](https://github.com/memorysmithapp/memorysmithapp-chat/milestone/1), not of this document.

The repository also holds:

- **Documents:** `.claude/CLAUDE.md` imports `AGENTS.md`; `AGENTS.md` maps the reading and the writing onto `PRD.md`, `ARCHITECTURE.md` and `SDLC.md`, which live in `docs/`, and `README.md`, and states the limits and invariants in one line each; `CHANGELOG.md` records what each version changed. The root holds only what a tool or a convention looks for there.
- **Scripts** under `scripts/`, Node only and run before anything is installed: the checks of the workflow *Quality*, the decision of the workflow *Release*, the closing of a milestone, and the setup of the repository's GitHub settings.
- **Workflows:** *Quality* on every pull request and push to `main` or a `release/` branch, *Staging* by hand, *Release* on every push to `main` ([§5](#5-operation)).
- **GitHub configuration**: the ruleset `main`, the branch protection of `main`, the write of the teams `maintainers` and `contributors`, the settings the setup script applies, and the GitHub environments `staging` and `production`.

**The direction between the projects is single** ([INV-07](#inv-07-the-projects-reference-each-other-in-one-direction)): `memorysmithapp-chat-infra` references the build of the frontend and the entry point of the backend; the frontend and the backend reference neither each other nor the infrastructure. Infrastructure code never lives in the backend, and a stack is never defined inside it.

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
| `package.json` | The one home of the version (`version`), the package manager pinned (`packageManager`), and the scripts `quality`, `test`, `typecheck` and `test:packages`; private, named `@memorysmithapp/chat` |
| `pnpm-workspace.yaml` | The projects of the workspace, and esbuild allowed to install its binary |
| `pnpm-lock.yaml` | Written by pnpm |
| `memorysmithapp-chat-frontend/` | The page: `src/main.tsx` starts it, `src/App.tsx` draws it, `src/runtime-config.ts` reads `/config.json`, `src/i18n/` holds `en_US` and `pt_BR`; `vite.config.ts` answers `/config.json` from the untracked `config.local.json` while serving on a workstation, as `config.example.json` shows |
| `memorysmithapp-chat-backend/apps/api/` | The API: `src/app.ts` the routes under `/api`, `src/settings.ts` the variables it reads, `src/handler.ts` the entry point Lambda invokes |
| `memorysmithapp-chat-infra/cdk.json` | The account, the region, both environments, the repository and the subject of its OIDC tokens |
| `memorysmithapp-chat-infra/bin/app.ts` | The CDK app; `stacks/index.ts` declares every stack of both environments and of the account |
| `memorysmithapp-chat-infra/config/environment.ts` | Reads an environment from `cdk.json`, refusing a pairing with another MemorySmith; names the stacks |
| `memorysmithapp-chat-infra/constructs/` | `deployment.ts`: the version, the commit and the tags; `log-groups.ts`: every log group declared, tagged and kept a month; `memorysmith-ready.ts`: the guard of a deploy |
| `memorysmithapp-chat-infra/guard/` | `memorysmith-ready.ts`: whether the MemorySmith of an environment is serving; `handler.ts`: the custom resource that fails a deploy when it is not |
| `memorysmithapp-chat-infra/stacks/` | `api`, `hosting` and `release` of an environment; `github-delivery` and `budgets` of the account |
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

**Mechanism:** the MemorySmith of an environment is one field of `cdk.json`, and `environmentOf` in `memorysmithapp-chat-infra/config/environment.ts` refuses to synthesize a production that names any origin but `https://memorysmith.app`, or a staging that names it or a host outside `memorysmith.app`; `test/environments.test.ts` holds both refusals. The API stack and the release stack take the origin from there alone, into the function's `MEMORYSMITH_ORIGIN` and the page's `/config.json`, and the smoke of every delivery compares what both surfaces serve with that field.

### INV-07 The projects reference each other in one direction

`memorysmithapp-chat-infra` references `memorysmithapp-chat-frontend` and `memorysmithapp-chat-backend`; neither of those references the other or the infrastructure.

**Mechanism:** check 7 of [`scripts/quality.mjs`](../scripts/quality.mjs), run by the workflow *Quality*: it reads the imports of every source file of each project, by relative path and by package name, and fails on one that reaches a project its own may not. A path written as a string, as the infrastructure names the entry point of the API, is not an import and is not read. `scripts/quality.test.mjs` makes it fail on each kind of violation.

### INV-08 An environment is deployed only where its MemorySmith is serving

No stack of an environment of the chat is created or changed while the MemorySmith of the same environment is not deployed and serving ([ADR-006](#adr-006-a-deploy-is-guarded-by-the-memorysmith-it-pairs-with)).

**Mechanism:** the custom resource `Custom::MemorySmithReady` of the API stack, on every create and on every update to another commit, runs `memorysmithProblems` of `memorysmithapp-chat-infra/guard/memorysmith-ready.ts` and fails the deploy when it finds a problem; the function of the API depends on it, and the hosting and the release stacks depend on the API stack, so nothing is changed before it passed, from a workflow or from a workstation. On delete it always succeeds. The check reads, signing in to nothing: `<origin>/config.json` names the environment and an API and a connector under the origin's host; `<api>/health` answers `ok` for the environment; `POST <connector>/mcp` answers 401 with the OAuth challenge and names the environment. Both workflows run the same check first, as `pnpm -C memorysmithapp-chat-infra memorysmith-ready`, which fails in seconds. `test/memorysmith-ready.test.ts` holds each refusal, and `test/api.test.ts` the dependency.

## 4. Integrations

*Instruction: every external system the project depends on, and what it uses from each.*

**AWS**, the account of MemorySmith, `us-east-1` ([ADR-002](#adr-002-the-account-and-the-zones-of-memorysmith-with-stacks-and-names-of-the-chats-own)): CloudFront with Origin Access Control for S3 and for Lambda, S3, Lambda (Node.js 24, arm64) with a function URL, ACM, Route 53 (records in the existing zones of MemorySmith), CloudWatch Logs, AWS Budgets, IAM with GitHub OIDC. What the chat takes from what MemorySmith created in the account, and never changes: the hosted zones `memorysmith.app` and `stg.memorysmith.app`, the OIDC provider of GitHub, declared by the stack `MemorysmithGithubDelivery` of `memorysmithapp`, and the `cdk bootstrap` of the region, whose roles the delivery roles assume (*observed* in `memorysmithapp`'s `docs/ARCHITECTURE.md`, 2026-12-08). The cost allocation tags `app:project` and `app:environment` are active in the account (*observed*, idem), so the budgets of the chat read them.

**MemorySmith.** Each environment knows the origin of the MemorySmith of the same name ([INV-06](#inv-06-each-environment-reaches-only-the-memorysmith-of-the-same-name)): the page links to it, `/api/health` names it, and a deploy reads its public surfaces — `/config.json`, the API's `/health` and the connector's OAuth challenge — before it changes anything ([INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving)). Both environments answered them on 2026-12-08, and the first delivery of staging passed its guard (*observed*: the custom resource logged `SUCCESS` on `Create`).

**Stack:** TypeScript 5.7, React 19 with Vite 6 and i18next; Hono 4 on Lambda; AWS CDK 2; Vitest; pnpm 12 and Node.js 24.

**GitHub.**

- *Rulesets, branch protection and settings:* the ruleset `main` and the branch protection of `main` of [INV-03](#inv-03-main-changes-only-through-a-pull-request), the write of the organization's teams `maintainers` and `contributors` on the repository, and the description, topics, merge options, wiki and discussions, all through the REST API by `scripts/setup-repo.sh` with the `gh` of an administrator.
- *Teams:* the organization's teams `maintainers` (who merges to `main`, today the owner alone) and `contributors` (branches, issues and pull requests), each with write on its repositories (*declared* by the owner). The script requires both teams to exist and gives each write, leaving a higher role as it is; it does not create teams or change their members.
- *Issues and milestones:* GitHub's blank issue, its default labels and the product label families a repository declares in [`SDLC.md` §2](SDLC.md#2-issues-and-milestones); a milestone per version, closed by the workflow *Release* once the version is released.
- *Actions:* the workflows *Quality*, *Staging* and *Release* on `ubuntu-latest`, with Node 24 from `actions/setup-node` and the pnpm of `packageManager` through Corepack, and `aws-actions/configure-aws-credentials` for the delivering jobs. Nothing they run installs a system package, so the label is left to follow GitHub's images.
- *Environments:* `staging` and `production`, each with the variable `AWS_ROLE_ARN`, the role of the stack `MemorysmithChatGithubDelivery` of the same name; the subject of a run's OIDC token names its environment, which is what each role trusts ([ADR-005](#adr-005-delivery-roles-per-environment-and-the-budgets-deployed-by-hand)).

**npm.** Any package a repository of the organisation publishes uses the scope `@memorysmithapp`. The npm organisation `memorysmithapp` exists since 2026-10-12, which reserves the scope, and is on the **free plan, which publishes public packages only**; a private package would need the paid Teams plan (*declared* by the owner). No npm token exists (*declared*). Therefore, in the `package.json` of every repository of the organisation:

- **A package published under `@memorysmithapp` declares `"publishConfig": { "access": "public" }`.** npm publishes a scoped package as *restricted* by default, and on the free plan that publish fails with `402 Payment Required`; written in `package.json`, the access does not depend on somebody remembering `--access public`.
- **A package never meant to be published declares `"private": true`**, which stops `npm publish` whatever the plan. The root `package.json` of this repository is one.
- **Publishing from CI goes through npm *trusted publishing* from GitHub Actions (OIDC)**, with no stored token, set up by the repository that first publishes, in an issue of its own.

## 5. Operation

*Instruction: what runs, where, with which permissions and secrets.*

**Quality** (`.github/workflows/quality.yml`) runs on every pull request and every push to `main` or to a `release/` branch, with `contents: read`, no secret and no AWS credential: `scripts/quality.mjs` and its tests, then `pnpm install --frozen-lockfile`, the type checks and the tests of every project, the build of the page and the synthesis of every stack, which bundles the function. It reads the branch from `GITHUB_HEAD_REF` or `GITHUB_REF_NAME` for check 1.

**Staging** (`.github/workflows/staging.yml`) runs by hand, on the branch chosen, one run at a time (`concurrency: deliver-staging`), in the GitHub environment `staging`: it checks that MemorySmith staging is serving ([INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving)), builds the page, assumes `memorysmith-chat-github-staging` through OIDC, deploys `MemorysmithChatStagingApi`, `MemorysmithChatStagingHosting` and `MemorysmithChatStagingRelease` with the commit of the run, and closes with the smoke. It is dispatched only on the owner's go-ahead ([`SDLC.md` §8](SDLC.md#8-tests-and-review)).

**Release** (`.github/workflows/release.yml`) runs on every push to `main`, and by hand only on a tag. Its job *Decide* runs `scripts/release.mjs`; when the decision is anything but nothing, *Deliver production*, in the GitHub environment `production`, checks that MemorySmith production is serving, builds the page, assumes `memorysmith-chat-github-production`, deploys the three stacks of production and runs the smoke; only then does *Release* write the tag and the GitHub Release and close the milestone, with `contents: write` and `issues: write` for the workflow's own `GITHUB_TOKEN`. It pushes the tag with git, as `github-actions[bot]`, reads whether a Release exists and creates it with `gh`, and closes the milestone through the REST API with `gh` in `scripts/close-milestone.mjs`. A tag pushed with that token starts no other workflow.

**What a delivery deploys.** The three stacks of an environment, by name: `…Api` (the guard of [INV-08](#inv-08-an-environment-is-deployed-only-where-its-memorysmith-is-serving), then the function, its URL and their log groups), `…Hosting` (the bucket, the distribution, the certificate, the records `A` and `AAAA` of the chat's host, the Origin Access Controls and the permissions that let only the distribution invoke the function) and `…Release` (the build and `/config.json` published into the bucket, the distribution invalidated). The version is the root `package.json`'s and the commit arrives as `-c commit=…`; both are tags of those stacks (`app:version`, `deploy:sha`), beside `app:project` = `memorysmith-chat` and `app:environment`.

**The smoke** (`pnpm -C memorysmithapp-chat-infra smoke --environment <name> --commit <sha>`) reads `https://<host>/config.json` and `https://<host>/api/health` and passes when both name the environment, the version, the commit and the MemorySmith of `cdk.json`, and the API carries the header `x-memorysmith-chat-version`; it asks again for up to five minutes while CloudFront drops the previous entry document.

**Deployed by hand, once per account and whenever they change**, from a workstation with administrator credentials, never by a run ([ADR-005](#adr-005-delivery-roles-per-environment-and-the-budgets-deployed-by-hand)):

```sh
pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatGithubDelivery
pnpm -C memorysmithapp-chat-infra exec cdk deploy MemorysmithChatBudgets --parameters AlarmEmail=<address>
```

The first writes the roles `memorysmith-chat-github-staging` and `memorysmith-chat-github-production` and outputs their ARNs, which are the variable `AWS_ROLE_ARN` of the GitHub environment of the same name. The second writes the budgets `memorysmith-chat-monthly` (US$ 20 a month, the whole chat) and `memorysmith-chat-staging-monthly` (US$ 5, its staging), alerting at 80% and 100% actual and 100% forecast, and 100% actual and forecast; CloudFormation keeps the address for the deploys that follow, and the repository, which is public, never holds it. Both were deployed on 2026-12-08, the roles' ARNs set in both GitHub environments, and the budgets read back with their limits and filters (*observed*).

`scripts/setup-repo.sh` runs on a person's machine, once when the repository is created and again whenever its settings drift, with the permissions of the administrator whose `gh` it uses; it needs no token of its own. It refuses a repository not owned by an organization, an organization without the team `maintainers` or `contributors`, and a repository whose default branch has no commit yet, since a branch protection names an existing branch. It does not create the GitHub environments, which are created once, by hand, with their variable.

## 6. Architecture decision records

*Instruction: the decisions behind the architecture, one record each, in the format below.*

Each record has an identifier, never reused; its context, decision, rationale and consequences; its date, status and **origin**. A decision that changes keeps its old record, marked *Superseded by ADR-NNN*, and a new record states the new decision.


### ADR-001 The stack and the layout of MemorySmith, in a workspace of three projects

- **Context:** the chat is a frontend, a backend and the infrastructure that delivers them (#5), built by the same owner and agents as `memorysmithapp` and `memorysmithapp-site`, which already deliver to the same account.
- **Decision:** one pnpm workspace with `memorysmithapp-chat-frontend` (React 19, Vite, i18next with `en_US` and `pt_BR`), `memorysmithapp-chat-backend/apps/*` (Hono on Lambda, Node.js 24, TypeScript) and `memorysmithapp-chat-infra` (AWS CDK 2, Vitest), in the stack and the shape of `memorysmithapp`'s, with the direction between them checked by `pnpm run quality` (INV-07). A library joins a project when the code that needs it does, not before: React Router, TanStack Query and Zod are not in yet.
- **Rationale:** the same stack means the same knowledge, the same tests and the same delivery patterns across the organization's repositories; the infrastructure, the hosting and the release copy `memorysmithapp-site`'s, which already deliver a page in this account.
- **Consequences:** the tools `memorysmithapp` keeps under `tools/` have no counterpart here: the chat has no command that operates it, and the folder exists once one does.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5, declared by the owner in #4.

### ADR-002 The account and the zones of MemorySmith, with stacks and names of the chat's own

- **Context:** the owner declared that the chat is delivered to the same AWS account as MemorySmith and its website (#4), under `chat.memorysmith.app` and `chat.stg.memorysmith.app`.
- **Decision:** the stacks are named `MemorysmithChat{Staging|Production}{Api|Hosting|Release}` and `MemorysmithChat{GithubDelivery|Budgets}`, the names the chat fixes start with `memorysmith-chat-`, and every stack is tagged `app:project` = `memorysmith-chat`. The records of the chat's hosts are written in MemorySmith's zones, as records of the chat's hosting stacks; the chat creates no zone, no OIDC provider and no bootstrap.
- **Rationale:** a prefix of its own keeps every delivery of the chat away from the stacks of `memorysmithapp` (`Memorysmith{Production|Staging}…`) and `memorysmithapp-site` (`MemorysmithSite…`), and the project tag keeps its cost apart on the bill, as `memorysmith-site` does for the website. `test/isolation.test.ts` holds the names, the records and what the chat does not create.
- **Consequences:** the chat depends on what MemorySmith created in the account (the zones, the OIDC provider, the bootstrap), and a change there is an issue of `memorysmithapp`. The cost of the chat also counts in the account budget `memorysmith-account-monthly` that `memorysmithapp` declares, and its staging in `memorysmith-staging-monthly`, which reads `app:environment` alone.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5.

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
- **Consequences:** a request with a body (`POST`, `PUT`) through an Origin Access Control to a function URL must carry the header `x-amz-content-sha256` with the SHA-256 of the body (*inferred* from AWS's documentation of Origin Access Control for Lambda; **To confirm**, since no such route exists). A route of the API is never cached by the distribution.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5.

### ADR-005 Delivery roles per environment, and the budgets, deployed by hand

- **Context:** the workflows deliver through GitHub OIDC with no stored key, as MemorySmith's do; the owner set the chat's budgets at US$ 20 a month for the whole chat and US$ 5 for its staging, alerting the address MemorySmith's alarms use, which the public repository must not hold.
- **Decision:** the stack `MemorysmithChatGithubDelivery` declares one role per environment, each assumed only by a run of this repository in the GitHub environment of that name and allowed only to assume the roles of `cdk bootstrap`; the stack `MemorysmithChatBudgets` declares the two budgets, filtered by `app:project` and, for staging, `app:environment`, with the address as the CloudFormation parameter `AlarmEmail`. Both are deployed by hand, never by a run.
- **Rationale:** a role per environment keeps a run of staging, which any branch can start, from the role of production; deploying the roles by hand keeps any run from changing what a run may do; a parameter keeps the address in the account, not in the repository, without a GitHub variable a run would need.
- **Consequences:** a change to a role or a budget reaches AWS only when somebody deploys it by hand, and the GitHub environments and their variables are created by hand, once.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5.

### ADR-006 A deploy is guarded by the MemorySmith it pairs with

- **Context:** the chat is useless, and its later features would write nowhere, in an environment whose MemorySmith is not deployed; the owner asked that the chat's infrastructure refuse to deploy there (#5).
- **Decision:** a Lambda-backed custom resource in the API stack checks the public surfaces of the MemorySmith of the environment on every create and every update to another commit, and fails the deploy when they do not answer for that environment; the workflows run the same check as a preflight. The check reads only what MemorySmith already publishes, and its smoke already reads: `/config.json`, `/health` and the challenge of `/mcp`.
- **Rationale:** a check inside CloudFormation holds for every path to a deploy, a hand `cdk deploy` included, which a step of a workflow alone does not; the preflight gives the same answer before anything is uploaded. Reading MemorySmith's stacks with CloudFormation was rejected: the delivery roles may only assume the roles of `cdk bootstrap`, and a stack existing is not a stack serving. Importing an export of MemorySmith's stacks was rejected: an export in use blocks the stack that declares it, so the chat would hold back MemorySmith's own deliveries.
- **Consequences:** a deploy of the chat fails while its MemorySmith is down or being replaced, and is run again once it serves; a redeploy of the same commit changes nothing and does not check again. A first deploy that fails leaves the API stack in `ROLLBACK_COMPLETE`, which the next `cdk deploy` deletes before it creates it again. The guard costs one function and its log group, run once per deploy.
- **Date:** 2026-12-08. **Status:** Accepted. **Origin:** #5, asked by the owner.
