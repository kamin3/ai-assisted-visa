# Data Model

This is the first-pass logical data model. It can be implemented in PostgreSQL, SQL Server, or another relational database with JSON support.

## VisaType

- `id`
- `code`
- `name_en`
- `name_ar`
- `description_en`
- `description_ar`
- `category`
- `status`: `active | inactive`
- `created_at`
- `updated_at`
- `created_by`
- `updated_by`

## VisaFlowVersion

- `id`
- `visa_type_id`
- `version_number`
- `status`: `draft | published | archived`
- `flow_schema_json`
- `published_at`
- `published_by`
- `created_at`
- `updated_at`

Only one published flow version should be active for a visa type at a time.

## Applicant

- `id`
- `first_name`
- `last_name`
- `email`
- `phone`
- `nationality`
- `residency_country`
- `preferred_language`: `en | ar`
- `created_at`
- `updated_at`

## Application

- `id`
- `applicant_id`
- `visa_type_id`
- `flow_version_id`
- `status`: `draft | in_progress | submitted | under_review | approved | rejected | cancelled`
- `current_state_id`
- `applicant_snapshot_json`
- `created_at`
- `updated_at`
- `submitted_at`

## ApplicationStateTransition

- `id`
- `application_id`
- `from_state_id`
- `to_state_id`
- `transition_reason`
- `rule_result_json`
- `llm_trace_id`
- `created_at`
- `created_by_type`: `applicant | admin | system | agent`

## UploadedDocument

- `id`
- `application_id`
- `document_type`
- `file_url`
- `status`: `uploaded | validating | valid | invalid | needs_review`
- `extracted_data_json`
- `validation_result_json`
- `created_at`
- `updated_at`

## ConversationSession

- `id`
- `applicant_id`
- `application_id`
- `current_agent`: `recommendation | visa_specific | document | admin_assistant`
- `language`: `en | ar`
- `status`: `active | closed`
- `created_at`
- `updated_at`

`application_id` can be null while the applicant is still in the recommendation phase.

## ConversationMessage

- `id`
- `session_id`
- `sender_type`: `applicant | assistant | system | admin`
- `agent_type`: `recommendation | visa_specific | document | admin_assistant`
- `message_text`
- `structured_payload_json`
- `llm_trace_id`
- `created_at`

## AgentHandoff

- `id`
- `session_id`
- `from_agent`
- `to_agent`
- `reason`
- `context_json`
- `created_at`

## AuditLog

- `id`
- `actor_type`: `admin | applicant | system | agent`
- `actor_id`
- `entity_type`
- `entity_id`
- `action`
- `before_json`
- `after_json`
- `created_at`

## RuleEvaluationLog

- `id`
- `application_id`
- `state_id`
- `rule_id`
- `input_json`
- `result_json`
- `created_at`
