# API Contract

This is a first-pass backend contract for the admin portal and applicant experience.

## Admin APIs

### Create Visa Type

`POST /api/admin/visa-types`

Request:

```json
{
  "code": "tourist_visa",
  "name": {
    "en": "Tourist Visa",
    "ar": "تأشيرة سياحية"
  },
  "description": {
    "en": "For short tourism visits.",
    "ar": "للزيارات السياحية القصيرة."
  },
  "category": "visit",
  "status": "inactive"
}
```

### Update Visa Type

`PATCH /api/admin/visa-types/{visaTypeId}`

### Delete Visa Type

`DELETE /api/admin/visa-types/{visaTypeId}`

Deletion should be blocked when submitted or in-progress applications reference the visa type.

### Activate or Deactivate Visa Type

`POST /api/admin/visa-types/{visaTypeId}/activate`

`POST /api/admin/visa-types/{visaTypeId}/deactivate`

Inactive visa types are hidden from recommendation and cannot be selected by applicants.

### Save Draft Flow

`PUT /api/admin/visa-types/{visaTypeId}/flow-draft`

Request:

```json
{
  "flowSchema": {}
}
```

The backend validates the JSON against `schemas/visa-flow.schema.json`.

### Publish Flow

`POST /api/admin/visa-types/{visaTypeId}/flow-draft/publish`

Publishing creates a new immutable `VisaFlowVersion`, archives the previous published version, and writes an audit log entry.

## Applicant Conversation APIs

### Start Hayyat Session

`POST /api/conversations`

Request:

```json
{
  "language": "en"
}
```

Response:

```json
{
  "sessionId": "session_123",
  "currentAgent": "recommendation",
  "messages": [
    {
      "sender": "assistant",
      "agent": "recommendation",
      "message": "Hello, I am Hayyat. I can help you find the right visa and guide you through the application steps."
    }
  ],
  "nextAction": {
    "type": "ask",
    "fields": ["nationality", "residency_country", "purpose_of_visit"]
  }
}
```

The greeting message is mandatory and must be persisted before the agent asks discovery questions.

### Send Conversation Message

`POST /api/conversations/{sessionId}/messages`

Request:

```json
{
  "message": "I am from India and I am coming for tourism.",
  "structuredPayload": {
    "nationality": "IN",
    "purpose_of_visit": "tourism"
  }
}
```

Possible response during recommendation:

```json
{
  "sessionId": "session_123",
  "currentAgent": "recommendation",
  "messages": [
    {
      "sender": "assistant",
      "agent": "recommendation",
      "message": "Based on your answers, Tourist Visa may be suitable for your trip."
    }
  ],
  "recommendations": [
    {
      "visaTypeId": "visa_123",
      "code": "tourist_visa",
      "name": {
        "en": "Tourist Visa",
        "ar": "تأشيرة سياحية"
      },
      "reason": "Your purpose of visit is tourism."
    }
  ]
}
```

### Select Recommended Visa

`POST /api/conversations/{sessionId}/select-visa`

Request:

```json
{
  "visaTypeId": "visa_123"
}
```

Response:

```json
{
  "sessionId": "session_123",
  "applicationId": "app_123",
  "currentAgent": "visa_specific",
  "handoff": {
    "fromAgent": "recommendation",
    "toAgent": "visa_specific",
    "reason": "applicant_selected_visa_type"
  },
  "currentState": {
    "id": "collect_trip_intent",
    "type": "form",
    "title": {
      "en": "Trip details",
      "ar": "تفاصيل الرحلة"
    },
    "fields": []
  }
}
```

## Application Workflow APIs

### Get Current Application State

`GET /api/applications/{applicationId}/state`

The response should be directly renderable by the applicant frontend.

### Submit Current State Payload

`POST /api/applications/{applicationId}/state/{stateId}/submit`

Request:

```json
{
  "payload": {
    "purpose_of_visit": "tourism",
    "planned_arrival_date": "2026-06-01",
    "stay_duration_days": 7
  }
}
```

Response:

```json
{
  "applicationId": "app_123",
  "fromStateId": "collect_trip_intent",
  "toStateId": "upload_passport",
  "transitionReason": "form_payload_valid",
  "currentState": {
    "id": "upload_passport",
    "type": "document"
  }
}
```

### Upload Document

`POST /api/applications/{applicationId}/documents`

Document validation should return structured results and may route the application to an LLM error explanation node when validation fails.
