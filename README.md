# memorysmithapp-chat

A standard assistant over Amazon Bedrock, integrated with [MemorySmith](https://memorysmith.app) through the system prompt, the MCP server and guardrails: each person holds a chat subscription that sets the models they may use, their quotas and the storage of their conversations, projects and attachments, and the owner governs subscriptions and the policies for agents and subagents.

A person signs in with their MemorySmith account and, under the chat subscription the owner granted them, talks to Bedrock models that call MemorySmith's tools, inside a notebook and an agent profile when they choose, with projects, attachments, and one agent or a team, a lead model that delegates parts of a task to executor models as the notebooks' profiles, with the defaults of a new conversation kept on the page *Settings*; what they may do is in [`docs/PRD.md` §7](docs/PRD.md#7-features-and-rules). Staging answers on `chat.stg.memorysmith.app`, paired with MemorySmith staging, and production on `chat.memorysmith.app`, paired with MemorySmith production.

## Start

With Node 24 and Corepack (`corepack enable`), from the root:

```sh
pnpm run quality                              # the checks of the documents, the version and the direction between the projects
pnpm test                                     # their tests
pnpm install                                  # the workspace
pnpm typecheck && pnpm test:packages          # every project
pnpm -C memorysmithapp-chat-frontend build    # the page
pnpm -C memorysmithapp-chat-infra synth       # every stack, with no AWS credential
```

To see the page on a workstation, copy `memorysmithapp-chat-frontend/config.example.json` to `config.local.json` beside it and run `pnpm -C memorysmithapp-chat-frontend dev`.

## The projects

| Project | What it is |
|---|---|
| [`memorysmithapp-chat-frontend`](memorysmithapp-chat-frontend) | The page, React and Vite |
| [`memorysmithapp-chat-backend`](memorysmithapp-chat-backend) | The API, Hono on Lambda |
| [`memorysmithapp-chat-infra`](memorysmithapp-chat-infra) | The CDK of both environments and of the account, and the smoke of a delivery |
| [`memorysmithapp-chat-tools`](memorysmithapp-chat-tools) | The owner's command line, `pnpm tools`: subscriptions and usage |

How they are delivered, what is deployed by hand once, and how the owner grants a subscription with `pnpm tools onboard` are in [`docs/ARCHITECTURE.md` §5](docs/ARCHITECTURE.md#5-operation).

## Repository settings

The settings a copy of the files does not carry — description, topics, merge options, wiki and discussions off, private vulnerability reporting on, the ruleset `main` that protects the default branch, write for the organisation's teams `maintainers` and `contributors`, and the branch protection that lets only `maintainers` merge to `main` — are applied by a script, with `gh` authenticated as an administrator and [`jq`](https://jqlang.org/) installed. It was run with:

```sh
scripts/setup-repo.sh memorysmithapp/memorysmithapp-chat \
  "A standard assistant over Amazon Bedrock, integrated with MemorySmith through the system prompt, the MCP and guardrails, where each person's subscription sets their models, quotas and storage." \
  memorysmith,chat,amazon-bedrock,mcp,ai-agents,serverless,aws
```

It is idempotent: run it again whenever the ruleset, the branch protection or the settings drift, and it puts back only what differs.

## The documents

| Document | Answers |
|---|---|
| [`AGENTS.md`](AGENTS.md) (imported by [`.claude/CLAUDE.md`](.claude/CLAUDE.md)) | How an agent works here |
| [`docs/PRD.md`](docs/PRD.md) | What the product solves and delivers, under which rule |
| [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) | How the repository is organised, and why |
| [`docs/SDLC.md`](docs/SDLC.md) | How a change travels from an issue to a release |
| [`CHANGELOG.md`](CHANGELOG.md) | What changed in each version |

The version lives in the `version` field of [`package.json`](package.json).

## Licence

[MIT](LICENSE).
