const list = document.querySelector("#visa-list");
const form = document.querySelector("#visa-form");

const chatUrl = window.ADMIN_CONFIG?.chatUrl || "http://127.0.0.1:3010/chat";
for (const link of document.querySelectorAll(".chat-link")) {
  link.href = chatUrl;
}

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  const data = new FormData(form);
  await fetch("/api/visa-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      code: data.get("code"),
      name: {
        en: data.get("nameEn"),
        ar: data.get("nameAr")
      },
      description: {
        en: data.get("descriptionEn"),
        ar: ""
      },
      category: data.get("category"),
      status: data.get("status")
    })
  });
  form.reset();
  await loadVisaTypes();
});

async function loadVisaTypes() {
  const response = await fetch("/api/visa-types");
  const { visaTypes } = await response.json();
  list.innerHTML = "";

  for (const visaType of visaTypes) {
    const item = document.createElement("article");
    item.className = "visa-item";
    item.innerHTML = `
      <div class="visa-row">
        <div>
          <strong>${escapeHtml(visaType.name?.en || visaType.code)}</strong>
          <div>${escapeHtml(visaType.code)}</div>
        </div>
        <span class="badge ${visaType.status === "active" ? "" : "inactive"}">${escapeHtml(visaType.status)}</span>
      </div>
      <p>${escapeHtml(visaType.description?.en || "")}</p>
      <div class="visa-row">
        <a class="button-link secondary" href="/flow-builder?visaTypeId=${encodeURIComponent(visaType.id)}">Configure flow</a>
        <button class="secondary" data-action="toggle">${visaType.status === "active" ? "Deactivate" : "Activate"}</button>
        <button class="danger" data-action="delete">Delete</button>
      </div>
    `;

    item.querySelector("[data-action='toggle']").addEventListener("click", async () => {
      await fetch(`/api/visa-types/${visaType.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: visaType.status === "active" ? "inactive" : "active" })
      });
      await loadVisaTypes();
    });

    item.querySelector("[data-action='delete']").addEventListener("click", async () => {
      await fetch(`/api/visa-types/${visaType.id}`, { method: "DELETE" });
      await loadVisaTypes();
    });

    list.append(item);
  }
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

loadVisaTypes();
