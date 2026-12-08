# memorysmithapp-chat

A conversational workspace over [MemorySmith](https://memorysmith.app): a person chats with Amazon Bedrock models that read and write their notebooks through the MemorySmith MCP server, to compare models and strategies on everyday tasks.

The product does not exist in this repository yet: today it holds the documents it is built by and the checks that keep them true.

## Start

With Node 24 and Corepack (`corepack enable`), from the root:

```sh
pnpm run quality   # the checks the workflow Quality runs on every pull request
pnpm test          # their tests
```

## Repository settings

The settings a copy of the files does not carry — description, topics, merge options, wiki and discussions off, the ruleset `main` that protects the default branch, write for the organisation's teams `maintainers` and `contributors`, and the branch protection that lets only `maintainers` merge to `main` — are applied by a script, with `gh` authenticated as an administrator and [`jq`](https://jqlang.org/) installed. It was run with:

```sh
scripts/setup-repo.sh memorysmithapp/memorysmithapp-chat \
  "A conversational workspace over MemorySmith: chat with Amazon Bedrock models that read and write your notebooks through the MemorySmith MCP server, to compare models and strategies on everyday tasks." \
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
