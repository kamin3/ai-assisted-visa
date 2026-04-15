# Architecture

## Product Surfaces

### Admin Portal

Admins manage visa types and their application flows.

Core capabilities:

- Create, update, delete, activate, and deactivate visa types.
- Configure visa type metadata in English and Arabic.
- Define document requirements per visa type.
- Define dynamic form fields per visa type.
- Configure workflow steps as structured JSON.
- Publish versioned visa flows.
- Review audit logs for flow changes and application state transitions.

### Applicant Conversation Page

Applicants interact with Hayyat, the visa assistant.

The first assistant action must always be a greeting. After greeting, Hayyat starts the recommendation flow by asking for key details such as nationality, residency, and purpose of visit.

Applicant flow:

1. Hayyat greets the applicant.
2. Recommendation agent asks discovery questions.
3. Recommendation agent proposes active visa types.
4. Applicant selects a visa type.
5. Backend creates an application pinned to the latest published flow version.
6. Conversation transfers to the visa-specific agent.
7. Visa-specific agent guides the applicant through the state-machine flow.

## Backend Layers

### Workflow Engine

The workflow engine is the process backbone. It executes the configured state machine and records every transition.

Responsibilities:

- Load the published flow version for the selected visa type.
- Determine the current state.
- Validate submitted state payloads.
- Evaluate deterministic transitions.
- Persist transition records.
- Return the next renderable state to the frontend.

### Rules Engine

The rules engine handles deterministic decisions.

Examples:

- Passport expiry is at least 180 days from the validation date.
- Required documents are present.
- Nationality is eligible for a visa type.
- Host record exists in the accommodation database.
- DQ/HFF/host branching logic.

### AI Orchestration Layer

The AI layer provides assistance only at controlled nodes. It must not become the source of truth for eligibility, approval, or legal decision-making.

Supported providers:

- Locally deployed LLM
- Azure OpenAI
- Azure AI Vision or GPT-4o Vision-style multimodal model for document understanding

The first working example should use the Docker-deployed local model through an OpenAI-compatible API. The provider interface should remain clean so Azure OpenAI can replace it later through configuration. The code should route by capability rather than hardcoding model names, so deployments can be upgraded without changing application logic.

AI responsibilities:

- Generate Hayyat's empathetic applicant-facing messages.
- Recommend visa types based on active visa definitions and deterministic eligibility rules.
- Extract document fields through OCR and vision.
- Translate validation failures into plain Arabic or English.
- Explain deterministic branching outcomes, such as accommodation options.

## Auditability

Every compliance-relevant action must be traceable:

- Admin changes to visa type definitions.
- Admin changes to flow schemas.
- Published flow versions.
- Application state transitions.
- Rule evaluations.
- Document validation results.
- LLM calls that generate applicant guidance.

Applications should always reference the exact `VisaFlowVersion` used when they were created.
