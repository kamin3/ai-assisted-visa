# Admin Portal Requirements

## Visa Type Management

Admins can:

- Add a visa type.
- Update a visa type.
- Delete a visa type when no submitted applications depend on it.
- Deactivate a visa type.
- Reactivate a visa type.
- View visa type version history.

Recommended fields:

- Code
- English name
- Arabic name
- English description
- Arabic description
- Category
- Status
- Eligibility notes
- Processing time
- Fee notes
- Validity notes
- Entry type

## Flow Builder

Each visa type has a versioned JSON flow.

Supported step types:

- `form`
- `document`
- `branch`
- `llm`
- `notify`
- `submit`

Admins should be able to configure:

- Required form fields.
- Required documents.
- Document validation rules.
- Branching conditions.
- LLM explanation instructions.
- Applicant-facing messages.
- Next states.

## Publishing Rules

- Flow edits start as draft versions.
- Publishing validates the flow schema.
- Publishing archives the previously published version.
- New applications use the latest published version.
- Existing applications continue on their pinned flow version.

## Audit Requirements

The admin portal must audit:

- Visa type create/update/delete/deactivate/reactivate.
- Flow draft creation and edits.
- Flow publish events.
- Requirement changes.
- Document rule changes.
- LLM instruction changes.

## Dynamic Frontend Contract

The frontend should render the current state returned by the backend rather than hardcoding visa-specific screens.

Example render payload:

```json
{
  "applicationId": "app_123",
  "visaTypeCode": "tourist_visa",
  "flowVersion": 3,
  "currentState": {
    "id": "upload_passport",
    "type": "document",
    "title": {
      "en": "Upload passport",
      "ar": "تحميل جواز السفر"
    },
    "documents": [
      {
        "documentType": "passport",
        "required": true,
        "label": {
          "en": "Passport copy",
          "ar": "نسخة جواز السفر"
        }
      }
    ]
  },
  "assistantMessage": "Please upload a clear copy of your passport. I will check the expiry date and readable details for you."
}
```
