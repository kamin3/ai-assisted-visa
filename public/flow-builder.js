const visaTypeSelect = document.querySelector("#visa-type-select");
const visaTypeSummary = document.querySelector("#visa-type-summary");
const loadExisting = document.querySelector("#load-existing");
const flowTitle = document.querySelector("#flow-title");
const customFields = document.querySelector("#custom-fields");
const documents = document.querySelector("#documents");
const accommodationTitle = document.querySelector("#accommodation-title");
const accommodationOptions = document.querySelector("#accommodation-options");
const jsonPreview = document.querySelector("#json-preview");
const saveStatus = document.querySelector("#save-status");

const params = new URLSearchParams(window.location.search);
let visaTypes = [];

document.querySelector("#add-custom-field").addEventListener("click", () => addCustomField());
document.querySelector("#add-document").addEventListener("click", () => addDocument());
document.querySelector("#add-accommodation-option").addEventListener("click", () => addAccommodationOption());
document.querySelector("#generate-preview").addEventListener("click", generatePreview);
document.querySelector("#save-flow").addEventListener("click", saveFlow);
loadExisting.addEventListener("click", loadExistingFlow);
visaTypeSelect.addEventListener("change", renderVisaSummary);

await init();

async function init() {
  const response = await fetch("/api/visa-types");
  const data = await response.json();
  visaTypes = data.visaTypes || [];
  visaTypeSelect.innerHTML = visaTypes
    .map((visaType) => `<option value="${escapeHtml(visaType.id)}">${escapeHtml(visaType.name?.en || visaType.code)}</option>`)
    .join("");

  const selectedId = params.get("visaTypeId");
  if (selectedId && visaTypes.some((visaType) => visaType.id === selectedId)) {
    visaTypeSelect.value = selectedId;
  }

  addCustomField({ key: "email", type: "email", label: "Applicant email" });
  addCustomField({ key: "phone", type: "phone", label: "Applicant phone" });
  addDocument({ documentType: "passport", label: "Passport", extractFields: "full_name,passport_number,nationality,expiry_date" });
  addAccommodationOption({
    key: "hff",
    label: "Host Family and Friends",
    subFields: [
      { key: "host_email", type: "email", label: "Host email" },
      { key: "host_wait_preference", type: "select", label: "If no host record is found", options: "wait_for_host_approval,choose_booked_accommodation" }
    ]
  });
  addAccommodationOption({
    key: "booked_accommodation",
    label: "Booked Accommodation",
    subFields: [
      { key: "hotel_name", type: "text", label: "Hotel name" },
      { key: "booking_reference", type: "text", label: "Booking reference" }
    ]
  });

  renderVisaSummary();
  generatePreview();
}

function addCustomField(initial = {}) {
  const item = document.createElement("article");
  item.className = "visa-item builder-item";
  item.innerHTML = `
    <label class="field"><span>Field key</span><input data-field="key" value="${escapeHtml(initial.key || "purpose_of_visit")}"></label>
    <label class="field"><span>Label</span><input data-field="label" value="${escapeHtml(initial.label || "Purpose of visit")}"></label>
    <label class="field"><span>Type</span>${typeSelect(initial.type || "text", "type")}</label>
    <label class="field"><span>Options, for select</span><input data-field="options" value="${escapeHtml(initial.options || "")}" placeholder="option_one,option_two"></label>
    <button class="danger" type="button" data-action="remove">Remove</button>
  `;
  item.querySelector("[data-action='remove']").addEventListener("click", () => item.remove());
  customFields.append(item);
}

function addDocument(initial = {}) {
  const item = document.createElement("article");
  item.className = "visa-item builder-item";
  item.innerHTML = `
    <label class="field"><span>Document type</span><input data-field="documentType" value="${escapeHtml(initial.documentType || "passport")}"></label>
    <label class="field"><span>Applicant label</span><input data-field="label" value="${escapeHtml(initial.label || "Passport")}"></label>
    <label class="field"><span>Applies to</span>
      <select data-field="appliesTo">
        <option value="person">Person</option>
        <option value="dependent">Dependent</option>
        <option value="both">Person and dependents</option>
      </select>
    </label>
    <label class="field"><span>OCR extract fields</span><input data-field="extractFields" value="${escapeHtml(initial.extractFields || "full_name,passport_number,nationality,expiry_date")}"></label>
    <button class="danger" type="button" data-action="remove">Remove</button>
  `;
  item.querySelector("[data-field='appliesTo']").value = initial.appliesTo || "person";
  item.querySelector("[data-action='remove']").addEventListener("click", () => item.remove());
  documents.append(item);
}

function addAccommodationOption(initial = {}) {
  const item = document.createElement("article");
  item.className = "visa-item builder-item accommodation-builder-option";
  item.innerHTML = `
    <label class="field"><span>Accommodation key</span><input data-field="key" value="${escapeHtml(initial.key || "booked_accommodation")}"></label>
    <label class="field"><span>Applicant label</span><input data-field="label" value="${escapeHtml(initial.label || "Booked Accommodation")}"></label>
    <div class="stack" data-subfields></div>
    <div class="action-row">
      <button class="secondary" type="button" data-action="add-subfield">Add sub-field</button>
      <button class="danger" type="button" data-action="remove">Remove accommodation type</button>
    </div>
  `;
  item.querySelector("[data-action='remove']").addEventListener("click", () => item.remove());
  item.querySelector("[data-action='add-subfield']").addEventListener("click", () => addSubField(item.querySelector("[data-subfields]")));
  for (const subField of initial.subFields || []) {
    addSubField(item.querySelector("[data-subfields]"), subField);
  }
  accommodationOptions.append(item);
}

function addSubField(container, initial = {}) {
  const item = document.createElement("div");
  item.className = "sub-field-row";
  item.innerHTML = `
    <label class="field"><span>Key</span><input data-field="key" value="${escapeHtml(initial.key || "hotel_name")}"></label>
    <label class="field"><span>Label</span><input data-field="label" value="${escapeHtml(initial.label || "Hotel name")}"></label>
    <label class="field"><span>Type</span>${typeSelect(initial.type || "text", "type")}</label>
    <label class="field"><span>Options, for select</span><input data-field="options" value="${escapeHtml(initial.options || "")}"></label>
    <button class="danger" type="button" data-action="remove">Remove</button>
  `;
  item.querySelector("[data-action='remove']").addEventListener("click", () => item.remove());
  container.append(item);
}

function generatePreview() {
  const visaType = selectedVisaType();
  const customFieldSchemas = readFieldBuilderItems(customFields);
  const documentSchemas = [...documents.querySelectorAll(".builder-item")].map(readDocumentItem);
  const accommodationState = buildAccommodationState();
  const states = [];

  const firstDocumentId = documentSchemas.length ? uploadStateId(documentSchemas[0].documentType) : accommodationState.id;
  states.push({
    id: "collect_application_details",
    type: "form",
    title: { en: flowTitle.value || "Visa application details", ar: "تفاصيل طلب التأشيرة" },
    fields: customFieldSchemas,
    next: firstDocumentId
  });

  documentSchemas.forEach((documentSchema, index) => {
    const nextDocument = documentSchemas[index + 1];
    const stateId = uploadStateId(documentSchema.documentType);
    states.push({
      id: stateId,
      type: "document",
      title: { en: `Upload ${documentSchema.label}`, ar: "تحميل المستند" },
      documentType: documentSchema.documentType,
      required: true,
      appliesTo: documentSchema.appliesTo,
      validation: {
        ocr: true,
        extractFields: documentSchema.extractFields,
        rules: defaultDocumentRules(documentSchema.documentType)
      },
      onSuccess: nextDocument ? uploadStateId(nextDocument.documentType) : accommodationState.id,
      onFailure: `explain_${documentSchema.documentType}_error`
    });
    states.push({
      id: `explain_${documentSchema.documentType}_error`,
      type: "llm",
      agent: "visa_specific_agent",
      instruction: {
        en: `Explain the ${documentSchema.label} validation issue clearly and ask the applicant to correct it or re-upload.`,
        ar: "اشرح مشكلة التحقق من المستند واطلب من مقدم الطلب تصحيحها أو إعادة التحميل."
      },
      outputMode: "message",
      next: stateId
    });
  });

  states.push(accommodationState);
  states.push({
    id: "submit_application",
    type: "submit",
    title: { en: "Submit application", ar: "إرسال الطلب" },
    next: null
  });

  jsonPreview.value = JSON.stringify({
    schemaVersion: "1.0",
    visaTypeCode: visaType.code,
    startState: "collect_application_details",
    states
  }, null, 2);
}

async function saveFlow() {
  saveStatus.textContent = "";
  const visaType = selectedVisaType();
  let flowSchema;
  try {
    flowSchema = JSON.parse(jsonPreview.value);
  } catch {
    saveStatus.textContent = "JSON preview is not valid JSON.";
    return;
  }

  const response = await fetch(`/api/visa-types/${visaType.id}/flow`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ flowSchema })
  });
  const data = await response.json();
  if (!response.ok) {
    saveStatus.textContent = `Could not save flow: ${(data.details || [data.error]).join(", ")}`;
    return;
  }
  saveStatus.textContent = `Saved and attached to ${data.visaType.name?.en || data.visaType.code}.`;
}

async function loadExistingFlow() {
  const visaType = selectedVisaType();
  const response = await fetch(`/api/visa-types/${visaType.id}/flow`);
  const data = await response.json();
  if (!response.ok || !data.flow) {
    saveStatus.textContent = "No existing flow found for this visa type.";
    return;
  }
  jsonPreview.value = JSON.stringify(data.flow, null, 2);
  saveStatus.textContent = "Existing flow loaded into JSON preview.";
}

function buildAccommodationState() {
  const options = [...accommodationOptions.querySelectorAll(".accommodation-builder-option")].map((item) => {
    const key = getValue(item, "key");
    return {
      key,
      label: getValue(item, "label"),
      subFields: [...item.querySelectorAll(".sub-field-row")].map(readSubField)
    };
  });

  return {
    id: "collect_accommodation",
    type: "form",
    title: { en: accommodationTitle.value || "Accommodation details", ar: "تفاصيل السكن" },
    fields: [
      {
        key: "accommodation_option",
        type: "select",
        required: true,
        label: { en: "Accommodation type", ar: "نوع السكن" },
        options: options.map((option) => option.key),
        subFields: options.map((option) => ({
          showWhen: { field: "accommodation_option", equals: option.key },
          fields: option.subFields
        }))
      }
    ],
    next: "submit_application"
  };
}

function readFieldBuilderItems(container) {
  return [...container.querySelectorAll(".builder-item")].map((item) => readFieldItem(item));
}

function readFieldItem(item) {
  const type = getValue(item, "type");
  const field = {
    key: getValue(item, "key"),
    type,
    required: true,
    label: { en: getValue(item, "label"), ar: getValue(item, "label") }
  };
  const options = parseCsv(getValue(item, "options"));
  if (type === "select" && options.length) {
    field.options = options;
  }
  return field;
}

function readSubField(item) {
  return readFieldItem(item);
}

function readDocumentItem(item) {
  return {
    documentType: getValue(item, "documentType"),
    label: getValue(item, "label"),
    appliesTo: getValue(item, "appliesTo"),
    extractFields: parseCsv(getValue(item, "extractFields"))
  };
}

function defaultDocumentRules(documentType) {
  if (documentType !== "passport") return [];
  return [
    {
      id: "passport_validity_6_months",
      field: "expiry_date",
      operator: "greater_than_days_from_today",
      value: 180,
      failureMessage: {
        en: "Your passport must be valid for at least 6 months.",
        ar: "يجب أن يكون جواز السفر صالحاً لمدة 6 أشهر على الأقل."
      }
    }
  ];
}

function uploadStateId(documentType) {
  return `upload_${documentType.replaceAll("-", "_")}`;
}

function renderVisaSummary() {
  const visaType = selectedVisaType();
  visaTypeSummary.textContent = `${visaType.code} · ${visaType.status} · ${visaType.flowPath || "No flow attached"}`;
}

function selectedVisaType() {
  return visaTypes.find((visaType) => visaType.id === visaTypeSelect.value) || visaTypes[0];
}

function getValue(container, field) {
  return container.querySelector(`[data-field="${field}"]`)?.value?.trim() || "";
}

function parseCsv(value) {
  return String(value || "").split(",").map((item) => item.trim()).filter(Boolean);
}

function typeSelect(value, fieldName) {
  const types = ["text", "number", "date", "email", "phone", "select", "boolean"];
  return `<select data-field="${fieldName}">${types.map((type) => `<option value="${type}" ${type === value ? "selected" : ""}>${type}</option>`).join("")}</select>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
