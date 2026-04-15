# AI-Assisted Visa Process

AI-assisted visa application platform centered on a deterministic state-machine workflow and a conversational assistant named Hayyat.

The first working example uses a Docker-deployed local model through an OpenAI-compatible endpoint. Azure OpenAI remains the intended production provider once the prototype is working.

The product has two main surfaces:

- Admin portal for configuring visa types, requirements, document rules, and workflow versions.
- Applicant conversation page where Hayyat greets the applicant, recommends visa types, and guides the selected visa process.

## Core Principle

The state machine decides. Hayyat explains, guides, extracts, and recommends.

This keeps legal and compliance decisions deterministic, auditable, and admin-controlled while still allowing AI to improve the applicant experience.

## Current Artifacts

- [Architecture](docs/architecture.md)
- [Data model](docs/data-model.md)
- [Agent orchestration](docs/agent-orchestration.md)
- [Admin portal requirements](docs/admin-portal.md)
- [API contract](docs/api-contract.md)
- [LLM integration](docs/llm-integration.md)
- [Visa flow JSON schema](schemas/visa-flow.schema.json)
- [Example tourist visa flow](examples/tourist-visa.flow.json)

## Run The Prototype

Make sure the Docker model endpoint is available at:

```text
http://127.0.0.1:12434/engines/v1
```

Then start the app:

```bash
npm run dev
```

Open:

- Applicant chat: `http://127.0.0.1:3010/chat`
- Admin panel on the app server: `http://127.0.0.1:3010/admin`

To run the admin panel on its own port:

```bash
npm run admin
```

Open:

- Admin panel: `http://127.0.0.1:3011/admin`

## Conversation Memory

Hayyat keeps a small memory per conversation: known facts, last recommendations, current agent/application context, and recent turns.

By default this uses in-process memory:

```bash
MEMORY_PROVIDER=memory PORT=3010 npm run dev
```

To use Redis:

```bash
docker run --name hayyat-redis -p 6379:6379 -d redis:7-alpine
MEMORY_PROVIDER=redis REDIS_URL=redis://127.0.0.1:6379 PORT=3010 npm run dev
```

Development memory can be inspected at:

```text
GET /api/conversations/{sessionId}/memory
```

## Interaction Logs

The app writes structured JSONL logs for troubleshooting:

```text
logs/interactions.jsonl
```

Each entry includes a request ID, service name, event name, URL, duration, and relevant context such as session ID, application ID, workflow state transitions, recommendation results, document upload metadata, and LLM fallback reasons.

Useful examples:

```bash
tail -f logs/interactions.jsonl
rg '"event":"llm.reply.fallback"' logs/interactions.jsonl
rg '"sessionId":"session_123"' logs/interactions.jsonl
rg '"applicationId":"app_123"' logs/interactions.jsonl
```

File data and secrets are redacted before logging.

## First Build Milestones

1. Implement visa type management in the admin portal.
2. Implement versioned JSON flow configuration per visa type.
3. Implement the workflow engine with auditable state transitions.
4. Implement Hayyat's greeting and recommendation agent.
5. Implement visa-specific agent handoff after visa selection.
6. Implement document validation nodes with structured OCR and validation results.
