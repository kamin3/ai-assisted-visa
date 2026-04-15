# LLM Integration

Hayyat should feel natural and helpful, but the LLM must not be the legal decision-maker. The platform should use the LLM as an intelligence layer around a deterministic workflow engine.

## Working Example Provider

For the first working example, use a Docker-deployed local model exposed through an OpenAI-compatible API.

Default provider: `local`

Expected local endpoint:

```text
http://127.0.0.1:12434/engines/v1
```

Current detected Docker model options:

- `ai/qwen3:latest`
- `ai/qwen3:4B-F16`

The app should read `LLM_PROVIDER=local` and use:

- `LOCAL_LLM_BASE_URL`
- `LOCAL_LLM_API_KEY`
- `LOCAL_LLM_CHAT_MODEL`
- `LOCAL_LLM_VISION_MODEL`

This keeps the prototype self-contained while preserving the same provider interface we will later use for Azure OpenAI.

## Future Production Provider

Production provider: Azure OpenAI.

## Details Needed From Azure OpenAI

When switching to Azure OpenAI, please provide these values for each environment:

- Azure OpenAI endpoint, for example `https://your-resource-name.openai.azure.com`
- API key, shared through a secure secret channel, not committed to the repository
- API version
- Chat model deployment name
- Vision model deployment name, if document image understanding will use Azure OpenAI vision
- Embedding model deployment name, if we add retrieval over visa policy/FAQ/admin content
- Region, mainly for compliance and latency planning
- Rate limits or quota tier, if known

## Recommended Azure Deployments

Use separate deployment names by capability:

- `hayyat-chat`: natural applicant conversation, Arabic/English explanations, recommendation dialogue
- `hayyat-reasoning`: heavier admin assistance or complex flow explanation when needed
- `hayyat-vision`: OCR, document field extraction, expiry checks, and image quality assessment
- `hayyat-embeddings`: retrieval over official requirements, admin-authored help text, and FAQs

The exact model behind each deployment can change without code changes as long as the deployment names remain stable.

## What The LLM Can Do

- Greet the applicant naturally.
- Ask discovery questions for nationality, residency, purpose of visit, travel dates, and stay duration.
- Recommend active visa types using deterministic eligibility rules and admin-configured metadata.
- Transfer the conversation to a visa-specific agent after selection.
- Explain current state-machine steps in Arabic or English.
- Translate validation errors into plain language.
- Extract document fields when paired with a vision model.
- Summarize an application for admin review.

## What The LLM Must Not Do

- Approve or reject a visa application.
- Bypass required workflow states.
- Invent document requirements outside the published flow version.
- Recommend inactive visa types.
- Make final legal or compliance decisions.
- Mutate application state directly without the workflow engine recording a transition.

## Runtime Selection

The backend should route model calls by task:

```text
greeting / general chat -> hayyat-chat
recommendation dialogue -> hayyat-chat + rules engine
visa-specific guidance -> hayyat-chat + current state context
document OCR/extraction -> hayyat-vision
admin drafting assistance -> hayyat-reasoning
retrieval over policy/FAQ -> hayyat-embeddings + hayyat-chat
```

For the Docker/local prototype, the same routing interface should map to `LOCAL_LLM_CHAT_MODEL` and `LOCAL_LLM_VISION_MODEL`.

## Secret Handling

Secrets must live in environment variables or a managed secret store. They must not be written into flow JSON, admin-authored prompts, logs, or committed files.

Expected environment variables are listed in `.env.example`.

## Conversation Memory

Hayyat uses a small per-conversation memory object to make replies more context-aware:

- Known applicant facts
- Recent turns
- Last recommendations
- Current agent
- Application context

For the prototype, `MEMORY_PROVIDER=memory` uses in-process storage. For a longer-running deployment, set `MEMORY_PROVIDER=redis` and provide `REDIS_URL`.

The LLM receives a compact memory summary, not the full raw session object.
