const messages = document.querySelector("#messages");
const recommendations = document.querySelector("#recommendations");
const stateView = document.querySelector("#current-state");
const composer = document.querySelector("#composer");
const input = document.querySelector("#message");
const newSession = document.querySelector("#new-session");

let sessionId = null;
let applicationId = null;
let currentState = null;

newSession.addEventListener("click", startSession);

composer.addEventListener("submit", async (event) => {
  event.preventDefault();
  const message = input.value.trim();
  if (!message) return;

  appendMessage("applicant", message);
  input.value = "";

  const response = await fetch(`/api/conversations/${sessionId}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message })
  });
  const data = await response.json();

  for (const messageItem of data.messages || []) {
    if (messageItem.sender === "assistant") {
      appendMessage("assistant", messageItem.message);
    }
  }
  renderRecommendations(data.recommendations || []);
});

async function startSession() {
  messages.innerHTML = "";
  recommendations.innerHTML = "";
  stateView.textContent = "No application yet.";
  applicationId = null;
  currentState = null;

  const response = await fetch("/api/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ language: "en" })
  });
  const data = await response.json();
  sessionId = data.sessionId;

  for (const message of data.messages) {
    appendMessage(message.sender, message.message);
  }
}

function appendMessage(sender, text) {
  const item = document.createElement("div");
  item.className = `message ${sender}`;
  item.textContent = text;
  messages.append(item);
  scrollMessagesToBottom();
}

function scrollMessagesToBottom() {
  messages.scrollTo({
    top: messages.scrollHeight,
    behavior: "smooth"
  });
}

function renderRecommendations(items) {
  recommendations.innerHTML = "";
  if (!items.length) {
    recommendations.textContent = "Your options will appear here when Hayyat has enough details.";
    return;
  }

  for (const item of items) {
    const button = document.createElement("button");
    button.className = "secondary";
    button.textContent = `Continue with ${item.name.en}`;
    button.addEventListener("click", () => selectVisa(item.visaTypeId));

    const wrapper = document.createElement("div");
    wrapper.className = "visa-item";
    wrapper.innerHTML = `<strong>${escapeHtml(item.name.en)}</strong><p>${escapeHtml(item.reason)}</p>`;
    wrapper.append(button);
    recommendations.append(wrapper);
  }
}

async function selectVisa(visaTypeId) {
  const response = await fetch(`/api/conversations/${sessionId}/select-visa`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ visaTypeId })
  });
  const data = await response.json();
  applicationId = data.applicationId;
  currentState = data.currentState;
  appendMessage("assistant", "Great, I’ll guide you through this visa step by step. First, please tell me whether you are applying only for yourself or also for dependents.");
  renderCurrentState(data.currentState);
}

function renderCurrentState(state) {
  currentState = state;
  stateView.innerHTML = "";

  if (!state) {
    stateView.textContent = "This application step is complete.";
    return;
  }

  if (state.type === "form") {
    renderFormState(state);
    return;
  }

  if (state.type === "document") {
    renderDocumentState(state);
    return;
  }

  const pre = document.createElement("pre");
  pre.textContent = JSON.stringify(state, null, 2);
  stateView.append(pre);
}

function renderFormState(state) {
  const form = document.createElement("form");
  form.className = "state-form";
  form.innerHTML = `<strong>${escapeHtml(state.title?.en || state.id)}</strong><p>Please complete these details so Hayyat can continue.</p>`;

  for (const field of state.fields || []) {
    form.append(createFieldElement(field));
    if (field.subFields?.length) {
      const subFieldContainer = document.createElement("div");
      subFieldContainer.className = "sub-field-group";
      subFieldContainer.dataset.parentField = field.key;
      form.append(subFieldContainer);

      const select = form.querySelector(`[name="${cssEscape(field.key)}"]`);
      const renderSubFields = () => {
        renderConditionalSubFields(subFieldContainer, field, select.value);
      };
      select.addEventListener("change", renderSubFields);
      renderSubFields();
    }
  }

  const button = document.createElement("button");
  button.type = "submit";
  button.textContent = "Continue";
  form.append(button);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const payload = Object.fromEntries(new FormData(form).entries());
    const response = await fetch(`/api/applications/${applicationId}/state/${state.id}/submit`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload })
    });
    const data = await response.json();
    appendMessage("assistant", data.currentState?.type === "document"
      ? "Thank you. The next step is to upload your passport photo so I can continue the document check."
      : "Thank you. I’ve moved you to the next step.");
    renderCurrentState(data.currentState);
  });

  stateView.append(form);
}

function renderDocumentState(state) {
  const title = state.title?.en || "Upload document";
  const documentLabel = state.documentType === "passport" || state.documentType === "dependent_passport"
    ? "passport photo"
    : `${state.documentType || "document"} file`;
  const form = document.createElement("form");
  form.className = "state-form";
  form.innerHTML = `
    <strong>${escapeHtml(title)}</strong>
    <p>Please upload a clear ${escapeHtml(documentLabel)}. I’ll use this for the document validation step.</p>
    <div class="upload-box">
      <label class="field">
        <span>${escapeHtml(title)}</span>
        <input name="document" type="file" accept="image/*,.pdf" required>
      </label>
      <span class="field-note">Accepted for this prototype: image or PDF file.</span>
    </div>
  `;

  const button = document.createElement("button");
  button.type = "submit";
  button.textContent = `Upload ${formatOption(state.documentType || "document").toLowerCase()}`;
  form.append(button);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const file = new FormData(form).get("document");
    if (!file || !file.name) return;

    button.disabled = true;
    button.textContent = "Uploading...";

    const response = await fetch(`/api/applications/${applicationId}/documents`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        documentType: state.documentType,
        fileName: file.name,
        contentType: file.type,
        size: file.size,
        dataUrl: await fileToDataUrl(file)
      })
    });
    const data = await response.json();

    button.disabled = false;
    button.textContent = `Upload ${formatOption(state.documentType || "document").toLowerCase()}`;

    if (!response.ok) {
      appendMessage("assistant", "I couldn’t upload that file. Please try again with a clear image or PDF.");
      return;
    }

    const nextMessage = data.currentState?.documentType === "dependent_passport"
      ? "Thank you. I also need the passport photo for the next dependent before we continue."
      : data.currentState?.id === "select_accommodation_option"
      ? "Passport received. I could not confirm a host record in this prototype, so please choose how you would like to handle your accommodation."
      : "Document received. For this prototype, I’ve accepted the upload and moved you to the next step.";
    appendMessage("assistant", nextMessage);
    renderCurrentState(data.currentState);
  });

  stateView.append(form);
}

function createFieldElement(field) {
  const wrapper = document.createElement("label");
  wrapper.className = "field";
  const label = field.label?.en || field.key;
  const required = field.required ? "required" : "";

  if (field.type === "select") {
    wrapper.innerHTML = `
      <span>${escapeHtml(label)}</span>
      <select name="${escapeHtml(field.key)}" ${required}>
        ${(field.options || []).map((option) => `<option value="${escapeHtml(option)}">${formatOption(option)}</option>`).join("")}
      </select>
    `;
    return wrapper;
  }

  if (field.type === "boolean") {
    wrapper.innerHTML = `
      <span>${escapeHtml(label)}</span>
      <select name="${escapeHtml(field.key)}" ${required}>
        <option value="true">Yes</option>
        <option value="false">No</option>
      </select>
    `;
    return wrapper;
  }

  const inputType = field.type === "number" || field.type === "date" || field.type === "email" ? field.type : "text";
  wrapper.innerHTML = `
    <span>${escapeHtml(label)}</span>
    <input name="${escapeHtml(field.key)}" type="${inputType}" ${required}>
  `;
  return wrapper;
}

function renderConditionalSubFields(container, field, selectedValue) {
  container.innerHTML = "";
  const match = field.subFields.find((group) => group.showWhen?.field === field.key && group.showWhen?.equals === selectedValue);
  if (!match) {
    return;
  }

  const intro = document.createElement("p");
  intro.className = "field-note";
  intro.textContent = "Please add the details for this accommodation choice.";
  container.append(intro);

  for (const subField of match.fields || []) {
    container.append(createFieldElement(subField));
  }
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener("load", () => resolve(reader.result));
    reader.addEventListener("error", () => reject(reader.error));
    reader.readAsDataURL(file);
  });
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function cssEscape(value) {
  if (window.CSS?.escape) {
    return window.CSS.escape(value);
  }
  return String(value).replaceAll('"', '\\"');
}

function formatOption(value) {
  return escapeHtml(String(value).replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase()));
}

startSession();
