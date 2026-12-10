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

The chat delivers, in each environment and against the MemorySmith of the same name:

- **Sign-in with the MemorySmith account**, the chat being a connector of MemorySmith's MCP server ([RN-AUTH](#sign-in)).
- **Chat subscriptions**, granted and changed by the owner from the command line, which set the models, the storage quota, the usage quota and the subagent caps of each person ([RN-SUB](#subscriptions)).
- **Projects, conversations and attachments**, kept by the chat within the storage quota ([RN-STO](#storage)).
- **Conversations with Bedrock models**, streamed as they are written ([RN-CHAT](#conversations)), with the MemorySmith tools of the MCP server ([RN-MCP](#memorysmith-tools)), opened inside notebooks whose agent profiles the model chooses from for each task ([RN-CTX](#context-from-memorysmith)), under a guardrail ([RN-GRD](#guardrail)) and metered against the usage quota ([RN-USE](#usage)).
- **Teams**: a lead model that answers the conversation and executor models it delegates to, as the profiles of the conversation's notebooks, with limits the chat enforces ([RN-AGT](#teams)), and the **delegations** to them ([RN-DEL](#delegation)).
- **Settings**, the defaults every new conversation starts with, kept in the account ([RN-CHAT-006](#conversations)).

What changes next is the milestones and issues of the repository, never this section.

The chat is deliberately **not** (*declared*):

- **A tool to compare models side by side** on the same task. Choosing the right model for a task is a matter of policy, not of a comparison screen.
- **A second home for notes.** Notebooks, notes, guidance, templates, agent profiles and skills stay in MemorySmith; the chat keeps only its own conversations, projects and attachments.
- **A copy of MemorySmith's skills** in Bedrock or in the chat ([§4](#4-principles)).

## 4. Principles

- **MemorySmith is the source.** Guidance, agent profiles and skills are read from the MCP server when they are needed, never copied into the chat or into Bedrock, so a change in MemorySmith reaches the next conversation with no change to the chat (*declared*).
- **The chat enforces what MemorySmith declares.** A limit written in MemorySmith becomes a limit the chat applies, not a text the model is asked to respect (*declared*).
- **The subscription decides what a person reaches.** Models, quotas and storage come from the person's chat subscription, granted by the owner, never from what the person asks for in a request (*declared*).
- **Every model call is governed, whatever the model.** The same guardrail, the same metering and the same policy apply to every model and every delegation (*declared*).

## 5. Ubiquitous language

| Term | Meaning here |
|---|---|
| **MemorySmith** | The product of `memorysmithapp`: notebooks of Markdown notes that say how they want to be written, reached by people on its site and by assistants through its MCP server |
| **Notebook** | A notebook of MemorySmith. The chat reads and writes it through the MCP server and keeps none of it |
| **Main notebook** | The one notebook a conversation reads and writes |
| **Auxiliary notebook** | A notebook a conversation only reads, beside its main notebook |
| **Conversation settings** | What the gear of a conversation sets and shows: its notebooks, its agent or its team, its Bedrock settings, the context a run starts with, its model calls and the events of its runs |
| **Defaults** | The agent's model or the team, and the Bedrock settings, every new conversation starts with; they name no notebook, which each conversation chooses in its gear. They are set on the page *Settings* and kept in the account; changing them changes no conversation that exists |
| **Guidance** | What a notebook says it is for and the conventions it keeps, written in MemorySmith |
| **Skill** | A written method for a task, served by the MCP server with `get_skill` |
| **Agent profile** | A role a notebook declares in MemorySmith, in four parts: role, knowledge context, behavioral constraints and limits |
| **Agent of a conversation** | What answers a conversation without a team: the model the conversation chose, which works, for each task, as the agent profile of the conversation's notebooks that fits it, or as none |
| **Team** | What answers a conversation instead of one agent: a lead and its executors, with the limits the chat enforces on the conversation and its delegations — MemorySmith tools, budget, depth and concurrency. It belongs to the conversation, or to the defaults |
| **Lead** | The model of a conversation with a team: it talks with the person and coordinates, with no profile of its own, and chooses for each part of a task an executor and the profile it works as |
| **Executor** | A model of a team that takes the parts of a task the lead delegates; the lead is given what each does well and what it costs |
| **Delegation** | A part of a task the lead gives to an executor: it works on the executor's model, as the profile the lead chose or none, with the conversation's context and notebooks, and sees only the task |
| **Connector** | A client of the MemorySmith MCP server; MemorySmith records on every note the person who authorized it and the connector that wrote it (*observed*, in `whoami`) |
| **Chat subscription** | What a person holds in the chat, separate from their MemorySmith subscription: a status, an entitlement and quotas, granted by the owner |
| **Entitlement** | The Bedrock models a chat subscription may use |
| **Storage quota** | The room a chat subscription has for its conversations, projects and attachments |
| **Usage quota** | How much model use a chat subscription has in a month |
| **Conversation** | An exchange between a person and a model, with every tool call and delegation it made |
| **Project** | A group of conversations with instructions and attachments of its own |
| **Attachment** | A file a person gives a conversation or a project, for the model to read |
| **Guardrail** | An Amazon Bedrock Guardrail every model call goes through |
| **Owner** | Whoever operates the chat and grants its subscriptions |

## 6. Journeys

### The owner grants a subscription

1. The person signs in to MemorySmith of the environment once, so that their account exists there.
2. The owner runs `pnpm tools onboard --environment <name> --email <address> --status <trial|active> --models <ids> --storage <size> --usage <US$>` ([`ARCHITECTURE.md` §5](ARCHITECTURE.md#5-operation)); `pnpm tools models` lists the identifiers of the catalog.
3. Later changes go through `pnpm tools subscription set`; `pnpm tools report subscriptions` and `pnpm tools report usage` show what each subscription holds and spends.

### The person works in a conversation

1. The person opens the chat's host and signs in with their MemorySmith account; MemorySmith asks them to authorize the chat as a connector.
2. Without an admitted subscription, the page says why and whom to ask ([RN-SUB-002](#subscriptions)).
3. They start a conversation with a first message, or with a file attached before it, on the same screen as any conversation. Behind the gear of the composer, beside *Attach*, they choose, before or after it, its main notebook and its auxiliary notebooks, one agent on a model their subscription allows, or a team, a lead model and executor models, and its Bedrock settings; they start from the defaults of the page *Settings* and each is chosen on its own; the composer has no field for any of them.
4. The answer streams as it is written; each MemorySmith tool call and each delegation appears in the conversation, collapsed, with its arguments and result. The gear shows the context a run starts with, section by section and notebook by notebook, each model call with what was sent and what came back, and the events of the runs.
5. They may stop a run, change the settings between messages, attach files to their next message, rename or delete it, and find a conversation by its title with the search of the header.

### The person organizes their work

1. The page does not offer projects: the API keeps them, with their instructions and attachments ([RN-STO-004](#storage)), and a conversation of a project is listed with the others and still reads them.
2. On the page *Settings* they set what every new conversation starts with: one agent's model or a team with its lead, executors and limits, and its Bedrock settings; the gear of a conversation changes that conversation only.
3. They read their usage per month, per model and per conversation, and the storage they have left, in the account menu and on the page *Usage*; each conversation shows its cost in the list.

## 7. Features and rules

Codes are append-only: never renumbered, never reused. A rule that stops holding stays on its own line, marked **Removed** with the version and the reason.

### Sign-in

- **RN-AUTH-001** A person signs in to the chat with their account of the MemorySmith of the same environment, by OAuth with PKCE, the chat being a connector of MemorySmith's MCP server; signing out ends the chat's session.
- **RN-AUTH-002** The API answers only a person signed in with a token MemorySmith of its own environment issued to the chat, unexpired; with no token, an expired one or one of the other environment, it answers 401.
- **RN-AUTH-003** The person's tokens stay in the chat's API, never in the browser, which holds only an opaque cookie; a session lasts at most 30 days, and the access token is renewed with the refresh token MemorySmith gave.
- **RN-AUTH-004** The chat shows the person with the face and the name MemorySmith shows: their Gravatar, their initials or their picture, uploaded or taken from their identity provider, read from MemorySmith at every load and kept nowhere; when MemorySmith does not answer, the face is their Gravatar and the name their e-mail.

### Subscriptions

- **RN-SUB-001** A chat subscription belongs to one MemorySmith account in one environment, and only the owner grants or changes it, with `pnpm tools`; nothing a person sends changes it.
- **RN-SUB-002** A person with no subscription, or a suspended or canceled one, is refused with a message that says why and whom to ask; a subscription in `trial` or `active` admits them.
- **RN-SUB-003** The entitlement names models of the chat's catalog; a model outside it is neither listed to the person nor accepted from them.
- **RN-SUB-004** The owner sees, per subscription, its status, entitlement, quotas, storage used and usage of the month, and never its conversations.

### Storage

- **RN-STO-001** The storage quota counts the bytes of the subscription's messages and attachments; a message is refused while the storage is full.
- **RN-STO-002** An upload past the storage quota is refused before its bytes are stored: its room is taken first and the upload may carry exactly the size declared; an upload that does not finish in 15 minutes gives its room back.
- **RN-STO-003** An attachment is a document (PDF, Word, Excel, CSV, HTML, text, Markdown; at most 4.5 MB) or an image (PNG, JPEG, GIF, WebP; at most 3.75 MB), of one project or one conversation, at most five each; a model reads those of its conversation and of its project that it can read, and is told which it cannot.
- **RN-STO-004** A project has a name and instructions; an attachment of a conversation goes with the next message sent, which shows it from then: it leaves the composer and can no longer be deleted on its own, and the model goes on reading it; deleting an attachment not yet sent, a conversation (with its messages and attachments) or a project (with its conversations and attachments) destroys its data and gives its room back.

### Conversations

- **RN-CHAT-001** A conversation runs on the model chosen in its settings, its agent's or its team's lead, never on one chosen in the composer, within what the subscription allows; the answer streams as it is written, and the conversation keeps its history.
- **RN-CHAT-002** What a run does is kept step by step, so a run that fails or is stopped keeps the messages and tool calls it already made.
- **RN-CHAT-003** A Bedrock failure is shown in words a person understands, by its kind: too many requests, the model not enabled, the conversation too long for the model, Bedrock unavailable, or another failure.
- **RN-CHAT-004** A run that fails after the person's message is kept keeps its failure after that message, so the conversation still shows it after the run ends and after signing in again; the failure is never given to a model as part of the conversation. A run refused before it keeps the message keeps nothing: the message goes back to where the person wrote it, with the failure shown beside it.
- **RN-CHAT-005** A conversation may set a temperature or a top P, not both, a ceiling for each answer's tokens under the one the quota and the model set, and up to four stop sequences; every model call of its runs sends them to Bedrock. Every call it makes is listed in its settings with what was sent (model, sections of the system prompt, number of messages and tools, inference and guardrail configuration) and what came back (stop reason, latency, tokens, guardrail units, cost), never with its text.
- **RN-CHAT-006** A new conversation starts with the defaults of the account, which name no notebook, within what the subscription allows now, and the gear changes only its own conversation; changing the defaults changes no conversation that exists.

### MemorySmith tools

- **RN-MCP-001** The model is offered the tools of the MemorySmith MCP server as the server lists them at the start of every run, so a tool the server adds appears with no change to the chat.
- **RN-MCP-002** Each tool call shows in the conversation with its name, arguments and result, collapsed until opened.
- **RN-MCP-003** A tool that fails returns its error to the model as the tool's result, and the run goes on.
- **RN-MCP-004** The person can stop a run at any point; it stops within a second while a model writes, keeping what it wrote, and otherwise before its next model call or tool call.

### Notebooks of a conversation

- **RN-NBK-001** A conversation has at most one main notebook and up to eight auxiliary notebooks, chosen among those the person reaches in MemorySmith; a notebook shared with them to read only can only be auxiliary. They are chosen in two combos, one for the main notebook and one for the auxiliary ones, each option with the notebook's name, description, count of notes and access, found by its name or description and filtered by tags; a read-only notebook is listed for the main one but cannot be chosen.
- **RN-NBK-002** A run reads, for every notebook of its conversation, the main one first, its context, the templates of its folders that have one, and, for one agent, its agent profiles in full, up to four of each notebook; the context says which notebook it writes in and which it only reads.
- **RN-NBK-003** In a conversation with notebooks, a MemorySmith tool that names a notebook is called only for one of them, and a tool that writes only for the main one. The same holds every delegation of its runs. A tool the server does not declare read-only writes. Any other call returns a tool error to the model, which the run goes on with; a write refused tells the model, as the context does, to write nothing elsewhere in its place but to stop and ask the person. A conversation with no notebook is held to none.

### Context from MemorySmith

- **RN-CTX-001** The system prompt is assembled in this order: the chat's preamble (who the assistant works for, on which model, today's date); the instructions of the MCP server; `whoami`; for each notebook of the conversation, its context, templates and profiles ([RN-NBK-002](#notebooks-of-a-conversation)), with, for one agent, the instruction to choose a profile for each task; which notebook it writes in and which it reads; the project's instructions; for a lead, its executors with what each does well and its price, the profiles it may give them, and the team's limits. The person's messages follow it. Skills are not in it: the model reads one with `get_skill` when a task needs it.
- **RN-CTX-002** The chat keeps nothing of MemorySmith: guidance, profiles and skills are read at the start of each run, and what a run read of them is kept in the history only as a note that it was read.
- **RN-CTX-003** No person chooses a conversation's profile: one agent chooses, for each task, the profile of its notebooks whose description fits it, says which, and names it in the Work session of that task when it is of the main notebook; a team's lead chooses one for each executor ([RN-DEL-001](#delegation)).
- **RN-CTX-004** The person sees, in the conversation's settings, the context a run would start with now, section by section and grouped by notebook, with its size.

### Guardrail

- **RN-GRD-001** Every model call, of every model and every delegation, goes through the guardrail of the environment, which filters hate, insults, sexual content, violence and misconduct in both directions and prompt attacks in the person's message; the chat refuses to make a call without it.
- **RN-GRD-002** An intervention of the guardrail is shown as such, with its message, not as a model error, and is kept in the conversation.

### Usage

- **RN-USE-001** Every model call records, under the subscription, its model, its input, output and cache tokens, its guardrail units and its cost estimated from the catalog's prices; it counts in the calendar month of UTC it was made in.
- **RN-USE-002** The usage quota is held before a call is made: a call that could pass what is left of the month is refused, or its answer limited to what is left, with a message that says the quota and the date it renews, the first day of the next month.
- **RN-USE-003** The person sees the usage of a month per model and per conversation; the owner sees tokens and cost per subscription and per model with `pnpm tools report usage`.

### Teams

- **RN-AGT-001** A conversation, or the defaults, has one agent or a team: a lead, the conversation's model, with no profile; executors, one to eight models, each once; the MemorySmith tools the conversation may call (all, unless the API is told otherwise; the page does not set them); a budget per conversation (or none); and the depth, concurrency and budget of its delegations. A team has no name and is kept with the conversation.
- **RN-AGT-002** A team narrows the subscription and never widens it: the lead and every executor are in the entitlement, and its depth and concurrency are within the subscription's caps; a subscription with depth 0 allows no team.
- **RN-AGT-003** Choosing a team changes none of a conversation's notebooks; a conversation with a team is offered only its tools, has any other tool call refused as a tool error, and stops at its budget, saying so.
- **RN-AGT-004** The conversation's settings show its agent and model, or its lead, its executors and its limits, and the lead is given its executors, the profiles of the conversation's notebooks and the limits.

### Delegation

- **RN-DEL-001** A model delegates only through the tool `delegate_to_model`, offered only to a conversation with a team, and only to its executors, each by its model, as a profile of the conversation's notebooks or none; the tool names each executor with what it does well and its price, and each profile with its description.
- **RN-DEL-002** A delegation goes no deeper, and a turn starts no more delegations, than both the team and the subscription allow.
- **RN-DEL-003** A delegation works on the executor named, as the profile the lead chose, with the conversation's context and notebooks, seeing only the task, under the same guardrail and usage quota; the delegations of a run share the budget the team gives them.
- **RN-DEL-004** A delegation the team refuses reaches the model as a tool error; each delegation shows in the conversation with its model, its work and its cost, and its calls count in the usage like any other.

## 8. Quality requirements

| Quality | Threshold |
|---|---|
| **Isolation** | No request reads or writes data of a subscription other than the one its token resolves to ([INV-09](ARCHITECTURE.md#inv-09-every-key-of-the-data-starts-with-the-subscription)) |
| **Governed calls** | 100% of model calls carry the guardrail ([INV-10](ARCHITECTURE.md#inv-10-every-model-call-carries-the-guardrail)) |
| **Quota overrun** | A month ends past the usage quota by at most the cost of one call's estimate error, never by a call made after the quota was reached |
| **Streaming** | The first words of an answer reach the page as the model writes them, with no wait for the whole answer |
| **Length of a run** | A run lasts at most 15 minutes, 25 model calls for the conversation and 15 for each delegation |
| **Languages** | The page speaks American English and Brazilian Portuguese, every text in both |

## 9. Acceptance criteria

The tests of `memorysmithapp-chat-backend/apps/api` hold each rule against a fake MemorySmith, a scripted model and an in-memory table, and the synth assertions of `memorysmithapp-chat-infra` hold what the stacks declare; a check on staging is done by a person using it.

| Rules | Checked by |
|---|---|
| RN-AUTH-001 to RN-AUTH-003 | `src/app.test.ts`: the client metadata document, the sign-in and its callback, sign-out, a token of another issuer, an expired token, a refresh; on staging: a person signs in and out |
| RN-AUTH-004 | `src/app.test.ts` and `src/auth/profile.test.ts`: the profile read with the person's token at every load, none when MemorySmith does not answer, a picture passed on only as PNG, JPEG or WebP; on staging: the face and the name match MemorySmith's for the same account |
| RN-SUB-001 to RN-SUB-004 | `src/app.test.ts`: the refusals and the entitlement; `memorysmithapp-chat-tools/src/commands.test.ts`: the commands and the reports; `test/api.test.ts`: the API may only read the subscriptions |
| RN-STO-001 to RN-STO-004 | `src/storage.test.ts`: projects, conversations, an upload past the quota refused before any byte is stored, a file a model cannot read, deletions giving back their room |
| RN-CHAT-005, RN-NBK-001 to RN-NBK-003 | `src/run.test.ts`: the notebooks as cards, a reader-only main notebook refused, the context of several notebooks in order, a write outside the main notebook refused, the inference settings sent and validated, the calls listed without their text; `src/conversations.test.ts` of the page: the search and the groups by day; on staging: a conversation with a main and an auxiliary notebook |
| RN-CHAT-001 to RN-CHAT-004, RN-USE-001, RN-USE-002 | `src/run.test.ts`: streaming, metering, the quota, the words of each failure, a failure kept and left out of the history; `src/transcript.test.ts` of the page: a kept failure shown; on staging: a conversation with an enabled model, and one with a model not enabled |
| RN-USE-003 | `src/app.test.ts` and `memorysmithapp-chat-tools/src/commands.test.ts`: the reports |
| RN-MCP-001 to RN-MCP-004, RN-CTX-001 to RN-CTX-004 | `src/run.test.ts`: the tools listed live, a tool error, the stop, the order of the context, the profiles offered to one agent to choose from and the profile of a Work session left to it, and what is not kept |
| RN-GRD-001, RN-GRD-002 | `src/run.test.ts`: the guarded message, a call refused with no guardrail, an intervention; `test/api.test.ts`: the guardrail and its version declared and given to the function |
| RN-CHAT-006, RN-AGT-001 to RN-AGT-004, RN-DEL-001 to RN-DEL-004 | `src/run.test.ts`: the defaults kept and a new conversation started from them, a team within the subscription with executors each once, the lead with no profile and told each executor's strengths and price, a tool excluded, the budget, a delegation to an executor as a profile, refused for an executor or a profile it does not have, its depth, its concurrency, its notebooks, and its cost; on staging: a conversation with a team whose lead delegates |
