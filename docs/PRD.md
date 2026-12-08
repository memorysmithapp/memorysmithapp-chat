# PRD

What `memorysmithapp-chat` solves and delivers, and under which rule: a standard assistant over Amazon Bedrock, integrated with MemorySmith through the system prompt, the MCP server and guardrails, where each person holds a chat subscription that sets the models they may use, their quotas and the storage of their conversations, projects and attachments, and the owner governs subscriptions and the policies for agents and subagents.

Claims carry their status when it is not obvious: *observed* (seen in this repository, in MemorySmith or in GitHub), *declared* (said by the owner of the organisation), *inferred* (an interpretation to confirm). What was not verified is marked **To confirm**.

## 1. Problem

A person reaches MemorySmith from an assistant today by installing its MCP server as a connector in a frontier assistant: Claude, ChatGPT or Grok (*declared*). That works, and leaves four gaps.

- **The assistant does not start inside MemorySmith.** The server asks to be read before anything is written: `whoami`, then the notebook's guidance, its folders and the template of the folder written in, and a skill before the task it covers (*observed*, in the instructions and the `whoami` of the MemorySmith MCP server). A frontier assistant learns that by calling tools in every conversation, and only if its model follows the instructions; nothing of it is in place when the conversation opens (*inferred*).
- **What MemorySmith declares, nobody enforces.** A notebook's agent profile has limits, and the server says of them "its limits are yours to keep, since the server enforces none of them" (*observed*, in `get_agent_profile`). The frontier assistant keeps them only as far as its model obeys a text (*inferred*).
- **The choice of model is the assistant's vendor's.** Each frontier assistant offers its own family of models; the range Amazon Bedrock offers, and the choice of a model per task, are out of reach (*declared*).
- **Usage is not governed.** Which models a person may use, how much they may spend, under which guardrail, and how agents and subagents are used inside a task are decided by each assistant's vendor, not by whoever offers MemorySmith (*declared*).

## 2. Audience

| Who | What they need from the chat |
|---|---|
| **The person** who holds a MemorySmith account and a chat subscription | To work with Bedrock models on their notebooks with the notebook's way of writing already in place; to keep conversations, projects and attachments; to know what their subscription allows and how much of it they used (*declared*) |
| **The owner**, who operates MemorySmith and the chat | To grant and change each subscription — status, models, quotas, storage — from the command line, as `memorysmithapp` does with `pnpm tools onboard`; to see usage and cost per subscription; to set the guardrail and the policies for agents and subagents (*declared*) |

## 3. Goals and scope

**Today the repository holds an empty chat:** a page and an API that say which version an environment serves and which MemorySmith it pairs with, and nothing a person can use yet (*observed*). What its first version holds is the milestone [`v0.1.0`](https://github.com/memorysmithapp/memorysmithapp-chat/milestone/1) and its issues, never this section.

The chat is deliberately **not** (*declared*):

- **A tool to compare models side by side** on the same task. Choosing the right model for a task is a matter of policy, not of a comparison screen.
- **A second home for notes.** Notebooks, notes, guidance, templates, agent profiles and skills stay in MemorySmith; the chat keeps only its own conversations, projects and attachments.
- **A copy of MemorySmith's skills** in Bedrock or in the chat ([§4](#4-principles)).

## 4. Principles

- **MemorySmith is the source.** Guidance, agent profiles and skills are read from the MCP server when they are needed, never copied into the chat or into Bedrock, so a change in MemorySmith reaches the next conversation with no change to the chat (*declared*).
- **The chat enforces what MemorySmith declares.** A limit written in MemorySmith becomes a limit the chat applies, not a text the model is asked to respect (*declared*).
- **The subscription decides what a person reaches.** Models, quotas and storage come from the person's chat subscription, granted by the owner, never from what the person asks for in a request (*declared*).
- **Every model call is governed, whatever the model.** The same guardrail, the same metering and the same policy apply to every model and every subagent (*declared*).

## 5. Ubiquitous language

| Term | Meaning here |
|---|---|
| **MemorySmith** | The product of `memorysmithapp`: notebooks of Markdown notes that say how they want to be written, reached by people on its site and by assistants through its MCP server |
| **Notebook** | A notebook of MemorySmith. The chat reads and writes it through the MCP server and keeps none of it |
| **Guidance** | What a notebook says it is for and the conventions it keeps, written in MemorySmith |
| **Skill** | A written method for a task, served by the MCP server with `get_skill` |
| **Agent profile** | A role a notebook declares in MemorySmith, in four parts: role, knowledge context, behavioral constraints and limits |
| **Agent definition** | What the chat runs an agent under: an agent profile, or a definition of the chat, together with the policy the chat enforces on it — models, MemorySmith tools, guardrail, budget |
| **Subagent** | An agent a model delegates part of a task to, inside the same conversation, on a model of its own |
| **Connector** | A client of the MemorySmith MCP server; MemorySmith records on every note the person who authorized it and the connector that wrote it (*observed*, in `whoami`) |
| **Chat subscription** | What a person holds in the chat, separate from their MemorySmith subscription: a status, an entitlement and quotas, granted by the owner |
| **Entitlement** | The Bedrock models a chat subscription may use |
| **Storage quota** | The room a chat subscription has for its conversations, projects and attachments |
| **Usage quota** | How much model use a chat subscription has in a month |
| **Conversation** | An exchange between a person and a model, with every tool call and subagent it made |
| **Project** | A group of conversations with instructions and attachments of its own |
| **Attachment** | A file a person gives a conversation or a project, for the model to read |
| **Guardrail** | An Amazon Bedrock Guardrail every model call goes through |
| **Owner** | Whoever operates the chat and grants its subscriptions |

## 6. Journeys

*Instruction: the paths a member of the audience follows through the product, step by step.*

## 7. Features and rules

*Instruction: what the product provides, as business rules with codes `RN-{AREA}-{NNN}`.*

Codes are append-only: never renumbered, never reused. A rule that stops holding stays on its own line, marked **Removed** with the version and the reason.

## 8. Quality requirements

*Instruction: the measurable qualities the product holds, each with its threshold.*

## 9. Acceptance criteria

*Instruction: how each rule is checked, by its code.*
