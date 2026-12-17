# SDLC

How a change travels in this repository, from a need to a release. It does not say what the product does or under which rule ([`PRD.md`](PRD.md)), nor how the repository is organised ([`ARCHITECTURE.md`](ARCHITECTURE.md)).

A repository that ships something deployable extends [§10](#10-release) and [§11](#11-rollback) for what it ships, and changes nothing else here without an issue of its own.

## Contents

1. [The life cycle of a change](#1-the-life-cycle-of-a-change)
2. [Issues and milestones](#2-issues-and-milestones)
3. [Branches](#3-branches)
4. [Commits](#4-commits)
5. [When an issue closes](#5-when-an-issue-closes)
6. [Pull request](#6-pull-request)
7. [A blocked merge](#7-a-blocked-merge)
8. [Tests and review](#8-tests-and-review)
9. [Versioning](#9-versioning)
10. [Release](#10-release)
11. [Rollback](#11-rollback)
12. [Done criteria](#12-done-criteria)

## 1. The life cycle of a change

| # | Stage | Where it lives | What is true at this stage |
|---|---|---|---|
| 1 | **Need** | Whoever felt it | A friction, a risk or an idea. Nothing is promised |
| 2 | **Issue** | A GitHub issue | The need is written down, as the friction and not only as a solution |
| 3 | **Triage** | Comments on the issue | One of three outcomes: accepted into a milestone, kept open without one, or closed as *not planned* with the reason |
| 4 | **Branch** | The `release/vX.Y.Z` of the issue's milestone, or a single-purpose branch for what [§3](#3-branches) allows | Work starts, and only on an explicit go-ahead from the owner, which puts the issue in a milestone |
| 5 | **Commits** | The branch | Code, test, document and changelog move together |
| 6 | **Pull request** | GitHub | The single PR of the branch, reviewed and merged by a maintainer |
| 7 | **Merge** | `main` | What is in the documents is true on `main` |
| 8 | **Release** | A tag and a GitHub Release | Written by the release workflow, never by hand |

`main` is protected: every change reaches it through a pull request, without exception, documentation, maintenance and version bumps included. Nobody pushes to `main`, and nobody uses `--admin`, *Bypass rules*, `--no-verify` or an equivalent. Only a **maintainer**, a member of the organization's team `maintainers`, merges to `main`: the branch protection of `main` refuses anyone else's merge, and the ruleset `main` requires no approval, so a maintainer's merge, of their own pull request included, is green and bypasses nothing. A contributor keeps write on the repository: branches, pull requests, the workflows they dispatch, and merges into a `release/vX.Y.Z`, never into `main`. The only writes that reach the repository outside a pull request are the annotated tags the release workflow writes on already merged commits.

No stage is skipped out of haste, with one named exception: a **defect that blocks use** goes straight to stage 4, and the issue describing it is written along with the fix, not before it.

## 2. Issues and milestones

**Issues use GitHub's blank default.** There are no issue templates and no pull request template; the format of a pull request is the text of [§6](#6-pull-request).

**GitHub's default labels are the base, and are never removed** (`bug`, `documentation`, `enhancement`, `question`, …). No label is created for what a default one already says, nor for a state: being accepted for a version is the **milestone**, and having been delivered or refused is the way the issue was **closed**.

**A repository may add product label families on top of them**, to say which part of its product an issue touches. A family answers one question and has one prefix, such as `domain:` for the business domain an issue affects or `layer:` for the part of the product it touches (web, backend, infra). Each family is declared here: the question it answers and when it is applied, then each value with its description and color, and the `gh label create` command that creates it on GitHub. No script creates labels, so this list and its commands are what keep GitHub and the document in agreement.

This repository declares no product labels.

**An issue before implementing.** When the owner asks for an opinion, or says "open the issue", the answer is to register the issue and ask; implementation starts only on an explicit go-ahead.

**The go-ahead puts the issue in a milestone**, the version that will carry it, and work starts on the branch [§3](#3-branches) assigns it: for anything delivered, that milestone's `release/vX.Y.Z`, created from `main` if it does not exist yet. An issue whose change reaches `main` by a single-purpose branch takes the milestone of the next version, the one whose cut carries its `[Unreleased]` entry: while a `release/vX.Y.Z` is open, that release's, since its branch brings `main` in before its cut ([§3](#3-branches)); otherwise the version after the last released one.

**A cycle is planned from every open issue.** Before the work of a cycle starts, the agent reviews every open issue of the repository with the owner, not only the one the request names: it says which ones touch what is about to be built, and recommends including them in the cycle. Leaving an issue out is the owner's decision, taken with a reason, such as a dependency not released yet or a decision still open; moving an issue to a later version is never a default, and the agent proposes it only with that reason. Otherwise a problem already registered is forgotten while the code around it changes, and the owner is led to forget it too.

**A milestone per version declares its scope.** An issue in milestone `vX.Y.Z` is accepted for that cycle; one without a milestone has not been decided yet. A larger piece of work is one parent issue with **sub-issues** for its parts, in the order they are built.

**Each repository stands on its own.** A repository created from `memorysmithapp-template` is a copy that follows its own life: nothing reaches it from the template, or from another repository of the organization, unless it brings it in. Comparing itself with the template, and choosing what to bring, is that repository's own work, done in one of its cycles under its own issues. A problem found in another repository is registered there, as one issue, and no sub-issue is opened elsewhere for it; the repository that found it fixes its own copy without waiting. Otherwise every change becomes an issue and a cycle in every repository, and issues in different repositories wait on each other.

**Refusal is an outcome, and it is written down:** the issue closes as *not planned*, with the reason in a comment.

**A document never describes the future. If it is in a document, it is true now.** What is not true yet lives in an issue:

| This | Goes to |
|---|---|
| A hypothesis of a need, a request, a reported friction | An issue |
| Scope under discussion, an alternative being evaluated | The issue itself, before a milestone |
| Roadmap, build order, target version | The milestone of the version, and the order of its sub-issues |
| A risk not yet addressed, an undecided question | A `question` issue, with the criterion that closes it in its body |
| Change history, release notes, revision dates | `CHANGELOG.md` and the git history |

### 2.1 Security findings

**A security finding is a draft private Security Advisory**, in the repository whose code holds the flaw, one per finding, and never an issue, a pull request, a commit message or a document: the repository is public, and any of those would disclose the flaw before production is rid of it. A vulnerability of a dependency that `pnpm audit` reports is a finding too, one advisory per dependency to bring up, whether it reaches what the repository delivers or only its tooling. The team `contributors` holds the organization role *Security manager*, so whoever works a fix reads every draft. A finding that spans repositories is registered in each of them, for its own part ([§2](#2-issues-and-milestones)).

**A report from outside arrives through the repository's private vulnerability reporting**, which opens such a draft and which `scripts/setup-repo.sh` turns on. The repository keeps no `SECURITY.md`: the reporting is the channel.

**An advisory enters a cycle by the owner's go-ahead, written in the advisory itself**, with its date and the version that will carry the fix, and by the GHSA identifier in the **description of that version's milestone**: an advisory takes no milestone, label or assignee, so the milestone names it instead. Its decisions, the fix chosen among the options included, are written in the advisory too.

**The fix is committed on the `release/vX.Y.Z` of that milestone**, like any change to what the repository delivers, its tooling or its dependencies ([§3](#3-branches)). Its commit message and its `CHANGELOG.md` entry describe the behavior a person or an agent now meets, never how the flaw was exploited, and reference neither an issue nor the advisory. The entry goes under `Security`, not `Fixed`: an advisory that is never published answers 404 to everybody outside, an identifier would point at the diff that closed the flaw, and the category is the only signal an installation of somebody else gets that the version is worth taking soon.

**An advisory closes once the workflow *Staging* delivers the fix and its smoke passes, and is closed, not published.** Its description then names the commit of the fix, the run of *Staging* that validated it and the version that carries it to production. Its GHSA identifier stays in the description of that version's milestone, so the release still says it carries a security fix.

## 3. Branches

| Prefix | Use | Lands on | Example |
|---|---|---|---|
| `release/` | The cycle of one version, named after its milestone, created from `main` | `main`, by the single pull request of the cycle | `release/v0.2.0` |
| `feat/` | One feature, worked apart from the rest of its cycle | The `release/vX.Y.Z` of its milestone, never `main` | `feat/setup-labels` |
| `fix/` | One fix, worked apart from the rest of its cycle | The `release/vX.Y.Z` of its milestone, never `main` | `fix/quality-anchor-slug` |
| `docs/` | Documentation and repository governance | `main` | `docs/sdlc-rollback` |
| `chore/` | Maintenance of what is not delivered: repository configuration, and CI where it is not delivered | `main` | `chore/bump-pnpm` |

`release/` carries no Conventional Commits type on purpose: a cycle holds many types at once. The commits inside it keep their types.

**Which branch takes what.** A change to what the repository delivers or publishes (code and its tests, a package and its dependencies, a script or workflow that builds, releases or publishes it) always lands on the `release/vX.Y.Z` of its issue's milestone: committed there, or brought there by a pull request whose base is that branch. It never reaches `main` any other way. In a repository whose scripts and workflows are themselves what it delivers, as this one, they count as delivered, the checks of its CI included, and the specific rule wins over the list below.

A single-purpose branch reaches `main` with a pull request of its own only when it touches nothing delivered or published: documents, the CI that checks the repository where it is not delivered, its configuration. Its `CHANGELOG.md` entry waits in `[Unreleased]` for the next cut ([§9](#9-versioning)). A **hotfix** is not an exception: it is a release of its own, the `release/vX.Y.Z` of the patch version, holding the fix and its cut ([§11](#11-rollback)).

**A workflow started by hand reaches `main` first.** GitHub dispatches a workflow only when its file exists on the default branch, and then runs the file as the branch chosen has it. A new workflow started by hand, such as one that delivers staging, therefore reaches `main` once, by a `chore/` branch holding only its file as the cycle's branch has it, so that the cycle can run it before its single pull request; every later change to it travels with its cycle. Dispatched on `main` before the cycle is merged, it fails, since what it delivers is not there yet.

A cycle has **one** branch and **one** pull request to `main` at its end. No pull request to `main` is opened per issue: it would need a branch per issue and leave a merge button available with the version half done. A `feat/` or `fix/` branch opens its pull request against the release branch of its milestone.

**Where a branch starts.** A `release/vX.Y.Z`, a `docs/` and a `chore/` branch are created from `main`, the branch they reach; a `feat/` or `fix/` branch is created from the release branch it lands on.

**The open cycle brings `main` in** whenever `main` gained a commit the release branch does not have — a `docs/` or `chore/` pull request, or a patch version ([§11](#11-rollback)) — and at the latest before its cut: a merge of `main` committed on the release branch itself, which is not `main` and takes no pull request. In `CHANGELOG.md` the sections already released stay as `main` has them, and `[Unreleased]` holds the entries of both: the cycle's and those `main` gained.

## 4. Commits

**Conventional Commits, imperative mood:** `feat:`, `fix:`, `docs:`, `chore:`, `ci:`, `test:`, `refactor:`, with a scope when it helps (`docs(sdlc): …`). The body says why, and references the issue by `#N`; the fix of a security finding references no issue and no advisory ([§2.1](#21-security-findings)).

**The unit of a commit is the whole behaviour change:** code, test, document and `CHANGELOG.md` in the same commit. It is what keeps documentation from being written from memory days after the decision.

**Commit and push along the branch**, never piling everything up at the end. Every commit builds and keeps the checks of [§8](#8-tests-and-review) passing.

**No version notes, revision dates or "internal document" footers** are written inside documents: they duplicate what git records and fall out of sync at once. History lives in `CHANGELOG.md` and in git.

### 4.1 When a commit touches each document

| Touches… | When the commit… |
|---|---|
| `PRD.md` | Creates, changes or removes a business rule, a term of the ubiquitous language, a journey, a quality requirement or an acceptance criterion |
| `ARCHITECTURE.md` | Changes the layout, a dependency, an integration, the mechanism of an invariant, or a decision (a new ADR, or one superseded) |
| `AGENTS.md` | Adds or removes a limit or an invariant, verifies a command, or changes where a kind of paragraph belongs |
| `README.md` | Changes the procedure to start or install, a prerequisite, a command a person types, or a capability the README mentions |
| `SDLC.md` | Changes the path to `main` or to a release |
| `CHANGELOG.md` | Changes anything a user of the repository can observe; a refactor, a test or a formatting adjustment with no observable effect does not |

A fix that **restores** what a document already describes touches no document but `CHANGELOG.md`.

On `main`, documents and code never diverge. Inside a branch they move in step: if the branch dies halfway, nothing inconsistent reached `main`; if it is merged, everything arrives together.

## 5. When an issue closes

The issue of a delivery closes **when its commit lands on the branch of the cycle**, the `release/vX.Y.Z` of its milestone, not when that branch reaches `main`: committed there, or merged there from a `feat/` or `fix/` branch, when the comment names the merge commit on the release branch, where the change landed. A commit on a `feat/` or `fix/` branch closes nothing. The issue of a change that reaches `main` by a single-purpose branch ([§3](#3-branches)) closes instead when its pull request is merged to `main`, and its comment names the merge commit: until then the owner has not accepted the change, and it may never reach `main`. The issue stays in its milestone and closes as `completed`, with a comment naming the commit. A refused issue closes as *not planned*, with the reason. A security advisory has no issue, and closes as [§2.1](#21-security-findings) says.

The consequence is counterintuitive and accepted: during the cycle there are closed issues whose work is not on `main` yet. What declares the scope of the version is the **milestone**; what takes everything to `main` is the single pull request of the cycle.

## 6. Pull request

A pull request references issues by `#N`, **never with `Closes #N`** or another closing keyword: the issue of a cycle closed already, when its commit landed on the release branch, and the issue of a single-purpose branch is closed after the merge with a comment naming the merge commit ([§5](#5-when-an-issue-closes)).

Every PR description has three sections, in this order.

### 6.1 Summary of changes

```
## Summary of changes

{what changed, grouped by issue, each group headed by its #N}
{every change that implements or alters a business rule cites its RN code}
```

### 6.2 Staging validation

```
## Staging validation

{the version staging served and the commit it was delivered from, and what was exercised on it}
{or: this repository has no staging environment, and what was exercised instead}
{or: nothing of this branch ran on staging, and the merge is the author's decision}
```

Nothing blocks the merge on this section: merging without a staging run is a decision of the author, and the section is what makes it one taken knowingly.

### 6.3 AI productivity analysis

The format of the main repository, with its scope indicators and its examples of technologies made independent of any one stack. Collect the data from the git history and the diff, without guessing and without omitting fields.

```
## AI productivity analysis

| Metric | Value |
|---|---|
| Lines of code handled (added + removed) | {loc_added + loc_removed} ({loc_added} added, {loc_removed} removed) |
| Branch duration | {duration} (from `{branch_start_date}` to `{pr_date}`) |
| Technologies involved | {comma-separated list} |

### Estimated human effort (without AI assistance)

> **Estimated effort:** {hours}h, roughly {total_days} working days (8h/day) or {total_weeks} working weeks (40h/week).
```

**How to fill in each field:**

- **Lines of code handled:** run `git diff --stat origin/main...HEAD` and add the insertions and deletions of the final totals line. Exclude lock files (`pnpm-lock.yaml`, `package-lock.json`) from the count.
- **Branch duration:** use the date of the first commit on the branch as the start, and today as the PR date.
- **Technologies involved:** list every language, runtime, framework, library, cloud service, CI system and tool touched by the diff. Derive it from the extensions of the changed files and from the imports, and do not list technologies that exist in the repository but were not touched by this PR.
- **Estimated human effort:** produce a single realistic estimate of how long one engineer would take to deliver the same result alone, without AI assistance. Base the estimate on:
  - **Volume:** total lines handled (added + removed), weighted by complexity, distinguishing repetitive code from code with dense logic.
  - **Breadth:** the number of distinct technologies involved, since each additional one adds a learning curve and an integration cost.
  - **Scope indicators:** the number of units of design the change adds or reshapes — modules, interfaces, routes, tools, workflows, scripts, documents — counting what the repository actually has, plus the test coverage added.
  - Express the result in hours, for example `8h` or `2h`. If the scope is very small (less than 1h), use `< 1h`.
- **Total estimated effort:** use the single hours value above. Then compute:
  - `{total_days}` = `{hours}` ÷ 8, rounded to one decimal place
  - `{total_weeks}` = `{hours}` ÷ 40, rounded to one decimal place
  - If the estimate is `< 1h`, treat it as `0.5h` for the arithmetic and note the approximation on the line itself.

## 7. A blocked merge

**If a merge is blocked, stop and report.** The protection of `main` is not worked around, even with administrative rights to do so: the ruleset and the branch protection are the real layer of guarantee, and going around them silently defeats the reason it exists. Report what blocked it, and let the owner decide.

## 8. Tests and review

**A green suite is necessary, not sufficient.** Before a change is called done it is exercised the way a person would use it: a document is read where it is rendered and its links followed, a script is run against a real target, a workflow is watched running. What was exercised is written in the PR's *Staging validation*.

**Delivering is the owner's decision.** A workflow that delivers a branch to staging, or to any other environment, is dispatched only on the owner's go-ahead in the session, and a go-ahead to implement is not one to deliver: the owner may be holding the environment for a reason of their own, such as a release of another repository that has to go with it. Here that is the workflow *Staging*, run by hand on a branch; running *Release* by hand on a tag, which delivers that version to production again ([§11](#11-rollback)); and deploying a stack by hand with `cdk deploy` ([`ARCHITECTURE.md` §5](ARCHITECTURE.md#5-operation)). The merge to `main` that delivers production through *Release* is already a maintainer's ([§1](#1-the-life-cycle-of-a-change)). Pushing a branch, which runs its CI, needs no go-ahead.

**What CI checks.** The workflow *Quality* runs on every pull request and every push to `main` or to a `release/` branch, and the ruleset of `main` requires it. It runs `pnpm run quality`, which checks that:

1. the root `package.json` has a SemVer `version`, and `CHANGELOG.md` has it as its latest released section, or the branch is `release/vX.Y.Z` bumping to it, or, before the first cut, it is `0.1.0`;
2. `CHANGELOG.md` keeps the Keep a Changelog format: `[Unreleased]` on top, dated versions in descending order, its six categories only, a compare link at the foot for every section;
3. `.claude/CLAUDE.md` is exactly `@../AGENTS.md`, and no `CLAUDE.md` sits at the root;
4. every relative link and anchor of every Markdown file resolves;
5. no document carries a version footer ("Last revised", "Internal development document" and the like);
6. every GitHub link at the foot of `CHANGELOG.md` names the repository the check runs in;
7. the projects reference each other in one direction: the infrastructure references the frontend and the backend, the tools reference the backend, and nothing references the infrastructure or the tools;

and `pnpm test`, the tests that make each check fail on a deliberate violation; then it installs the workspace and runs `pnpm typecheck`, `pnpm test:packages`, the build of the page and the synthesis of every stack. Every step runs locally the same way ([`AGENTS.md` §6](../AGENTS.md#6-verified-commands)).

**A maintainer reviews and merges** every pull request to `main`, and the merge is the review: no approval is required, and no review is requested by a file, since who may merge is the branch protection's ([§1](#1-the-life-cycle-of-a-change)). A contributor's cycle reaches `main` only by a maintainer's merge.

## 9. Versioning

**The version lives in the `version` field of the root `package.json`, and nowhere else.** No document repeats it; `CHANGELOG.md` records the versions that were cut.

**SemVer, with the 0.x caveat.** From `1.0.0` on, a contract break is a major bump, a new capability a minor one, a fix a patch. While the version is `0.x`, a contract break enters as a **minor** bump, recorded under `Changed` or `Removed`.

**`CHANGELOG.md` follows [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).** Every entry is born under `[Unreleased]`, in the commit of the change, in one of the categories `Added`, `Changed`, `Deprecated`, `Removed`, `Fixed`, `Security`, referencing its issue; the fix of a security finding goes under `Security` and references none ([§2.1](#21-security-findings)).

**A change that alters nothing shipped does not cut a version.** Documentation and repository governance are the typical case: it waits in `[Unreleased]` and goes out inside the next cycle, dated by the cut.

**The cut takes the whole `[Unreleased]`, and the accumulation decides the number.** No subset is picked, because the compare range in the foot of `CHANGELOG.md` covers every commit between two tags. The bump is the **largest that any accumulated entry requires**, not what the last change would require on its own.

## 10. Release

**Nobody tags by hand.** The tag and the GitHub Release are written after the merge, on the merged commit, with the notes of that version's section of `CHANGELOG.md`.

The bump flow, in this order:

1. On the branch `release/vX.Y.Z`, in **one commit** `chore(release): cut vX.Y.Z`: set `version` in the root `package.json` to `X.Y.Z`; in `CHANGELOG.md`, rename `[Unreleased]` to `[X.Y.Z] - YYYY-MM-DD` with the date of the cut, open a fresh empty `[Unreleased]` above it, and update the compare links in the foot.
2. Push the branch and open the single pull request of the cycle ([§6](#6-pull-request)).
3. A maintainer reviews and merges it. The bump never reaches `main` by a direct push.
4. The merge is a push to `main`, which runs the workflow **Release** on the merged commit:
   1. it reads the `version` of the root `package.json`;
   2. if the links at the foot of `CHANGELOG.md` do not name this repository, it does nothing: the changelog is still the copy of another repository's, as in a repository just created from `memorysmithapp-template`;
   3. if the tag `vX.Y.Z` already exists **on this commit**, it writes no tag, and creates the GitHub Release `vX.Y.Z` only if it is missing, with the notes of that version's section; if it exists on an **ancestor** of this commit, it does nothing either: the version was released earlier, and the push is not a release; if it exists on **any other** commit, it fails, because a version names one commit;
   4. if `CHANGELOG.md` has no released section `[X.Y.Z]`, it does nothing: the push was not a release;
   5. otherwise it writes the **annotated** tag `vX.Y.Z` on the merged commit and creates the GitHub Release `vX.Y.Z` with the notes of that section;
   6. after the Release, it closes the milestone `vX.Y.Z`. A milestone that still holds an open issue or pull request stays open, and the run summary names each one; a version with no milestone is not an error, and the summary says so. Neither fails the release.

**This repository delivers production in the same run**, before the tag ([`ARCHITECTURE.md` §5](ARCHITECTURE.md#5-operation)). When the decision is anything but nothing, the job *Deliver production* builds the page, deploys the API, the hosting and the release of production to AWS and runs the smoke, and the tag, the Release and the milestone come only after it succeeded. A delivery that fails leaves the version untagged and is run again from the Actions tab once the cause is fixed.

Every push to `main` runs the workflow, and only the push that carries a cut version's section with no tag yet releases anything; a push that releases nothing closes no milestone. A run that failed is run again from the Actions tab once the cause is fixed; a tag that already names the merged commit is left as it is, a Release that is missing is created, and the milestone is closed on that run too, so running it again is safe and finishes what the failed run left.

**A repository that publishes to npm** adds to this flow the publish of the cut version, from the workflow that releases it, through npm trusted publishing; its packages declare `"publishConfig": { "access": "public" }`, and every package not meant to be published declares `"private": true`. Why both fields are required is in [`ARCHITECTURE.md` §4](ARCHITECTURE.md#4-integrations) (npm).

When a cycle is cut, every issue delivered in it is closed already ([§5](#5-when-an-issue-closes)), and the ones left behind move to the milestone of the next version: an accepted issue nobody reassessed is a silent promise. Moving them is a person's decision; the workflow only names them and leaves the milestone open until somebody closes it.

## 11. Rollback

A released version that turns out wrong is **never undone by moving or deleting its tag**: a version names one commit, and somebody may have taken it already.

This repository ships a deployable, production. While the fix travels, production returns to the previous version by running the workflow *Release* by hand, from the Actions tab, on the tag `vX.Y.Z` of that version: the run finds the tag on its own commit and delivers it again, writing no tag. A run by hand on anything but a tag is refused. Production then serves the previous version until the patch version is released, which delivers it. Before the first version is released there is no tag to return to.

The correction is a **new patch version**: the fix enters `[Unreleased]` under `Fixed` on the `release/vX.Y.Z` of that patch version, committed there or brought there from a `fix/` branch ([§3](#3-branches)), and is cut and released by the flow of [§10](#10-release).

**A fix of a released version while a cycle is open** becomes a patch version of its own when the released version is wrong in a way a person meets before the open cycle is cut; otherwise it enters the open cycle under `Fixed`. The criterion is the owner's, and the go-ahead says which. The patch is the `release/vX.Y.Z` of that patch version, created from `main`; once it is merged, the open cycle's branch brings `main` in ([§3](#3-branches)), so that its `package.json` and `CHANGELOG.md` keep the released patch.

## 12. Done criteria

An issue's work is done when, on the branch of the cycle ([§5](#5-when-an-issue-closes)):

- every point of its "Done when" holds, exercised the way a person would use it ([§8](#8-tests-and-review));
- the documents it touches and its `CHANGELOG.md` entry are in the same commit as the change ([§4](#4-commits));
- the commit is pushed and the checks of the branch are green;
- the issue, in its milestone, is closed as `completed`, with a comment naming the commit ([§5](#5-when-an-issue-closes)).

The version is done when its pull request is merged and its tag and Release exist.
