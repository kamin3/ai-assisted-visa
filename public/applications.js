const list = document.querySelector("#application-list");
const summary = document.querySelector("#applications-summary");
const refresh = document.querySelector("#refresh-applications");

refresh.addEventListener("click", loadApplications);

async function loadApplications() {
  list.innerHTML = "<p>Loading applications...</p>";
  const response = await fetch("/api/applications");
  const data = await response.json();
  const applications = data.applications || [];
  renderSummary(applications);
  renderApplications(applications);
}

function renderSummary(applications) {
  const submitted = applications.filter((application) => application.status === "submitted").length;
  const withDependents = applications.filter((application) => application.travelParty?.dependentCount > 0).length;
  summary.innerHTML = `
    <article class="metric-card"><span>Total</span><strong>${applications.length}</strong></article>
    <article class="metric-card"><span>Submitted</span><strong>${submitted}</strong></article>
    <article class="metric-card"><span>With dependents</span><strong>${withDependents}</strong></article>
  `;
}

function renderApplications(applications) {
  if (!applications.length) {
    list.innerHTML = "<p>No applications captured yet.</p>";
    return;
  }

  list.innerHTML = "";
  for (const application of applications) {
    const card = document.createElement("article");
    card.className = "application-card";
    card.innerHTML = `
      <div class="application-card-header">
        <div>
          <strong>${escapeHtml(application.visaTypeName?.en || application.visaTypeCode)}</strong>
          <span>${escapeHtml(application.id)}</span>
        </div>
        <span class="badge ${application.status === "submitted" ? "" : "inactive"}">${escapeHtml(application.status)}</span>
      </div>
      <div class="application-details">
        <div><span>Visa type</span><strong>${escapeHtml(application.visaTypeCode)}</strong></div>
        <div><span>Travel party</span><strong>${formatTravelParty(application)}</strong></div>
        <div><span>Documents</span><strong>${application.documents?.length || 0}</strong></div>
        <div><span>Created</span><strong>${formatDate(application.createdAt)}</strong></div>
      </div>
      <div class="application-section">
        <h3>Applicant facts</h3>
        ${renderKeyValues(application.applicant?.facts || {})}
      </div>
      <div class="application-section">
        <h3>Dependents</h3>
        ${renderDependents(application.dependents || [])}
      </div>
      <div class="application-section">
        <h3>Visit details</h3>
        ${renderPayloads(application.payloads || {})}
      </div>
      <details>
        <summary>Workflow audit trail</summary>
        ${renderTransitions(application.transitions || [])}
      </details>
    `;
    list.append(card);
  }
}

function renderKeyValues(values) {
  const entries = Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== "");
  if (!entries.length) return "<p>No details captured yet.</p>";
  return `<dl class="key-values">${entries.map(([key, value]) => `
    <div><dt>${formatKey(key)}</dt><dd>${escapeHtml(String(value))}</dd></div>
  `).join("")}</dl>`;
}

function renderPayloads(payloads) {
  const sections = Object.entries(payloads).filter(([, value]) => value && Object.keys(value).length);
  if (!sections.length) return "<p>No workflow details submitted yet.</p>";
  return sections.map(([stateId, payload]) => `
    <div class="payload-block">
      <strong>${formatKey(stateId)}</strong>
      ${renderKeyValues(payload)}
    </div>
  `).join("");
}

function renderDependents(dependents) {
  if (!dependents.length) return "<p>No dependents.</p>";
  return `<ul class="dependent-list">${dependents.map((dependent) => `
    <li>
      <strong>${escapeHtml(dependent.name || "Dependent")}</strong>
      <span>${dependent.passportUploaded ? `Passport uploaded: ${escapeHtml(dependent.passportFileName || "yes")}` : "Passport pending"}</span>
    </li>
  `).join("")}</ul>`;
}

function renderTransitions(transitions) {
  if (!transitions.length) return "<p>No transitions recorded yet.</p>";
  return `<ol class="transition-list">${transitions.map((transition) => `
    <li>
      <strong>${escapeHtml(transition.fromStateId || "start")}</strong>
      <span>to ${escapeHtml(transition.toStateId || "complete")} · ${escapeHtml(transition.transitionReason || "transition")} · ${formatDate(transition.createdAt)}</span>
    </li>
  `).join("")}</ol>`;
}

function formatTravelParty(application) {
  const count = application.travelParty?.dependentCount || 0;
  return count ? `With ${count} dependent${count === 1 ? "" : "s"}` : "Alone";
}

function formatDate(value) {
  if (!value) return "Not available";
  return new Intl.DateTimeFormat("en", {
    dateStyle: "medium",
    timeStyle: "short"
  }).format(new Date(value));
}

function formatKey(key) {
  return escapeHtml(String(key).replaceAll("_", " ").replace(/\b\w/g, (character) => character.toUpperCase()));
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

loadApplications();
