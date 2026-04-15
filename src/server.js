import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { buildGreeting, generateHayyatReply } from "./llm.js";
import { createRequestContext, logError, logInfo, logWarn } from "./logger.js";
import { appendConversationMemory, formatMemoryForPrompt, getConversationMemory } from "./memory.js";
import { extractFacts, recommendVisaTypes } from "./recommendation.js";
import {
  createApplication,
  createSession,
  getApplication,
  getCurrentState,
  getSession,
  getVisaType,
  listApplications,
  listVisaTypes,
  loadVisaFlow,
  saveApplication,
  saveSession,
  saveVisaTypes
} from "./store.js";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(rootDir, "public");

const server = createServer(async (request, response) => {
  const context = createRequestContext(request, "hayyat-chat");
  response.setHeader("X-Request-ID", context.requestId);
  try {
    await logInfo("request.start", {}, context);
    if (request.url === "/" && request.method === "GET") {
      await logInfo("request.redirect", { location: "/chat" }, context);
      return redirect(response, "/chat");
    }

    if (request.url?.startsWith("/api/")) {
      return handleApi(request, response, context);
    }

    return serveStatic(request, response, context);
  } catch (error) {
    await logError("request.error", error, {}, context);
    sendJson(response, 500, { error: "internal_server_error", message: error.message });
  } finally {
    await logInfo("request.finish", { statusCode: response.statusCode }, context);
  }
});

server.listen(config.port, config.host, () => {
  console.log(`AI-assisted visa prototype running at http://${config.host}:${config.port}`);
});

async function handleApi(request, response, context) {
  if (request.url === "/api/health" && request.method === "GET") {
    return sendJson(response, 200, {
      ok: true,
      llmProvider: config.llmProvider,
      localModel: config.localLlm.chatModel
    });
  }

  if (request.url === "/api/visa-types" && request.method === "GET") {
    return sendJson(response, 200, { visaTypes: await listVisaTypes() });
  }

  if (request.url === "/api/applications" && request.method === "GET") {
    return sendJson(response, 200, { applications: listApplications().map(toApplicationSummary) });
  }

  if (request.url === "/api/visa-types" && request.method === "POST") {
    const body = await readBody(request);
    const visaTypes = await listVisaTypes();
    const visaType = {
      id: body.id || `visa_${randomUUID()}`,
      code: body.code,
      name: body.name,
      description: body.description || { en: "", ar: "" },
      category: body.category || "visit",
      status: body.status || "inactive",
      flowPath: body.flowPath || "examples/tourist-visa.flow.json"
    };
    visaTypes.push(visaType);
    await saveVisaTypes(visaTypes);
    return sendJson(response, 201, { visaType });
  }

  const visaTypeMatch = request.url?.match(/^\/api\/visa-types\/([^/]+)$/);
  if (visaTypeMatch && request.method === "PATCH") {
    const body = await readBody(request);
    const visaTypes = await listVisaTypes();
    const index = visaTypes.findIndex((visaType) => visaType.id === visaTypeMatch[1]);
    if (index < 0) {
      return sendJson(response, 404, { error: "visa_type_not_found" });
    }
    visaTypes[index] = { ...visaTypes[index], ...body };
    await saveVisaTypes(visaTypes);
    return sendJson(response, 200, { visaType: visaTypes[index] });
  }

  if (visaTypeMatch && request.method === "DELETE") {
    const visaTypes = await listVisaTypes();
    await saveVisaTypes(visaTypes.filter((visaType) => visaType.id !== visaTypeMatch[1]));
    return sendJson(response, 200, { ok: true });
  }

  if (request.url === "/api/conversations" && request.method === "POST") {
    const body = await readBody(request);
    const greeting = buildGreeting(body.language || "en");
    const session = createSession({ language: body.language || "en", greeting });
    await appendConversationMemory(session, { assistantMessage: greeting });
    await logInfo("conversation.started", {
      sessionId: session.id,
      language: session.language,
      currentAgent: session.currentAgent
    }, context);
    return sendJson(response, 201, {
      sessionId: session.id,
      currentAgent: session.currentAgent,
      messages: session.messages,
      nextAction: {
        type: "ask",
        fields: ["nationality", "residency_country", "purpose_of_visit"]
      }
    });
  }

  const messageMatch = request.url?.match(/^\/api\/conversations\/([^/]+)\/messages$/);
  if (messageMatch && request.method === "POST") {
    return handleConversationMessage(response, messageMatch[1], await readBody(request), context);
  }

  const memoryMatch = request.url?.match(/^\/api\/conversations\/([^/]+)\/memory$/);
  if (memoryMatch && request.method === "GET") {
    return sendJson(response, 200, { sessionId: memoryMatch[1], memory: await getConversationMemory(memoryMatch[1]) });
  }

  const selectVisaMatch = request.url?.match(/^\/api\/conversations\/([^/]+)\/select-visa$/);
  if (selectVisaMatch && request.method === "POST") {
    return handleSelectVisa(response, selectVisaMatch[1], await readBody(request), context);
  }

  const appStateMatch = request.url?.match(/^\/api\/applications\/([^/]+)\/state$/);
  if (appStateMatch && request.method === "GET") {
    const application = getApplication(appStateMatch[1]);
    if (!application) {
      return sendJson(response, 404, { error: "application_not_found" });
    }
    return sendJson(response, 200, { applicationId: application.id, currentState: resolveApplicantState(application, getCurrentState(application), context) });
  }

  const submitStateMatch = request.url?.match(/^\/api\/applications\/([^/]+)\/state\/([^/]+)\/submit$/);
  if (submitStateMatch && request.method === "POST") {
    return handleSubmitState(response, submitStateMatch[1], submitStateMatch[2], await readBody(request), context);
  }

  const uploadDocumentMatch = request.url?.match(/^\/api\/applications\/([^/]+)\/documents$/);
  if (uploadDocumentMatch && request.method === "POST") {
    return handleDocumentUpload(response, uploadDocumentMatch[1], await readBody(request), context);
  }

  return sendJson(response, 404, { error: "not_found" });
}

async function handleConversationMessage(response, sessionId, body, context) {
  const session = getSession(sessionId);
  if (!session) {
    await logWarn("conversation.message.session_not_found", { sessionId }, context);
    return sendJson(response, 404, { error: "session_not_found" });
  }

  await logInfo("conversation.message.received", {
    sessionId,
    currentAgent: session.currentAgent,
    message: body.message
  }, context);

  session.messages.push({
    sender: "applicant",
    agent: session.currentAgent,
    message: body.message,
    createdAt: new Date().toISOString()
  });
  session.facts = { ...session.facts, ...extractFacts(body.message), ...(body.structuredPayload || {}) };

  const visaTypes = await listVisaTypes();
  const recommendations = recommendVisaTypes(visaTypes, session.facts);
  await logInfo("recommendation.evaluated", {
    sessionId,
    facts: session.facts,
    recommendationCodes: recommendations.map((recommendation) => recommendation.code)
  }, context);
  const memory = await appendConversationMemory(session, {
    applicantMessage: body.message,
    recommendations
  });
  const assistantPrompt = buildConversationPrompt({ session, memory, recommendations });

  let reply;
  try {
    reply = cleanAssistantText(await generateHayyatReply([{ role: "user", content: assistantPrompt }]));
    await logInfo("llm.reply.success", {
      sessionId,
      provider: config.llmProvider,
      model: config.localLlm.chatModel,
      recommendationCodes: recommendations.map((recommendation) => recommendation.code),
      message: reply
    }, context);
  } catch (error) {
    await logWarn("llm.reply.fallback", {
      sessionId,
      provider: config.llmProvider,
      error: error.message
    }, context);
    reply = recommendations.length
      ? buildFriendlyFallbackWithRecommendation(recommendations[0])
      : "Thanks. I just need one more detail so I can guide you properly: what is your nationality, where do you currently live, and what is the main purpose of your visit?";
  }

  session.messages.push({
    sender: "assistant",
    agent: session.currentAgent,
    message: reply,
    createdAt: new Date().toISOString()
  });
  saveSession(session);
  const updatedMemory = await appendConversationMemory(session, {
    assistantMessage: reply,
    recommendations
  });
  await logInfo("conversation.message.responded", {
    sessionId,
    currentAgent: session.currentAgent,
    memorySummary: updatedMemory.summary
  }, context);

  return sendJson(response, 200, {
    sessionId: session.id,
    currentAgent: session.currentAgent,
    messages: session.messages.slice(-2),
    recommendations,
    memorySummary: updatedMemory.summary
  });
}

function buildConversationPrompt({ session, memory, recommendations }) {
  const lastApplicantMessage = [...session.messages].reverse().find((message) => message.sender === "applicant")?.message || "";
  const safeRecommendations = recommendations.map((recommendation) => ({
    name: recommendation.name,
    reason: recommendation.reason
  }));
  const memoryContext = formatMemoryForPrompt(memory);

  if (recommendations.length) {
    return `
The applicant wrote: "${lastApplicantMessage}"
Session language: ${session.language}
Known applicant details: ${JSON.stringify(session.facts)}
${memoryContext}

The system found these suitable visa options:
${JSON.stringify(safeRecommendations)}

Write Hayyat's next message as a natural conversation.
Requirements:
- Reply in the session language unless the applicant clearly switched language.
- Keep the answer strictly about Qatar visa processes and travel to Qatar.
- Acknowledge the applicant's purpose in a warm way.
- Recommend the visa by its friendly name only.
- Briefly explain why it fits.
- Invite the applicant to select or confirm it.
- Use plain text only. No markdown and no emoji.
- Use careful wording like "looks suitable" or "may be the right option"; do not say it is guaranteed.
- Do not mention codes, JSON, internal rules, active status, or system logic.
- Do not ask another question unless it helps the applicant proceed.
`.trim();
  }

  if (session.facts.outOfScopeCountry) {
    return `
The applicant wrote: "${lastApplicantMessage}"
Session language: ${session.language}
Known applicant details: ${JSON.stringify(session.facts)}
${memoryContext}

The applicant appears to be asking about ${session.facts.outOfScopeCountry}, not Qatar. Hayyat only supports Qatar visa journeys.

Write Hayyat's next message as a natural conversation.
Requirements:
- Reply in the session language unless the applicant clearly switched language.
- Be warm and brief.
- Say you specialize in Qatar visa processes and cannot guide visa requirements for other countries.
- Offer to help if the applicant is travelling to Qatar.
- Do not recommend any visa type.
- Use plain text only. No markdown and no emoji.
- Do not mention internal rules, JSON, payloads, active status, or system logic.
`.trim();
  }

  if (session.facts.purposeOfVisit) {
    return `
The applicant wrote: "${lastApplicantMessage}"
Session language: ${session.language}
Known applicant details: ${JSON.stringify(session.facts)}
${memoryContext}

The system did not find an available visa option to recommend for this purpose right now.

Write Hayyat's next message as a natural conversation.
Requirements:
- Reply in the session language unless the applicant clearly switched language.
- Keep the answer strictly about Qatar visa processes and travel to Qatar.
- Be warm and careful.
- Do not say that a business, family, or tourist visa is suitable.
- Say that you cannot see an available option to recommend for that purpose right now.
- Ask whether the applicant wants to try a different purpose of visit or review the available visa types.
- Use plain text only. No markdown and no emoji.
- Do not mention internal rules, JSON, payloads, active status, or system logic.
`.trim();
  }

  return `
The applicant wrote: "${lastApplicantMessage}"
Session language: ${session.language}
Known applicant details: ${JSON.stringify(session.facts)}
${memoryContext}

Write Hayyat's next message as a natural conversation.
Requirements:
- Reply in the session language unless the applicant clearly switched language.
- Keep the answer strictly about Qatar visa processes and travel to Qatar.
- Be warm and helpful.
- Do not sound like a form.
- Ask for only the missing details needed to recommend a Qatar visa: nationality, residency country, and purpose of travel to Qatar.
- If some details are already known, do not ask for them again.
- Use plain text only. No markdown and no emoji.
- Do not mention internal rules, JSON, payloads, or system logic.
`.trim();
}

function buildFriendlyFallbackWithRecommendation(recommendation) {
  return `For travel to Qatar, that sounds like a good fit for ${recommendation.name.en}. I can guide you through that route and show you the required steps clearly. Please select it to continue.`;
}

function cleanAssistantText(text) {
  return text.replaceAll("**", "").replaceAll("__", "").trim();
}

function resolveApplicantState(application, state, context) {
  let current = state;
  const visited = new Set();

  while (current && (current.type === "branch" || current.type === "llm" || current.type === "submit")) {
    if (visited.has(current.id)) {
      break;
    }
    visited.add(current.id);

    if (current.type === "branch") {
      const nextStateId = resolveBranchNextStateId(current);
      recordSystemTransition(application, current.id, nextStateId, "prototype_branch_resolved");
      void logInfo("workflow.branch.resolved", {
        applicationId: application.id,
        fromStateId: current.id,
        toStateId: nextStateId,
        reason: "prototype_branch_resolved"
      }, context);
      application.currentStateId = nextStateId;
      current = getCurrentState(application);
      continue;
    }

    if (current.type === "llm") {
      const nextStateId = current.next;
      recordSystemTransition(application, current.id, nextStateId, "prototype_llm_explanation_resolved");
      void logInfo("workflow.llm_node.resolved", {
        applicationId: application.id,
        fromStateId: current.id,
        toStateId: nextStateId,
        reason: "prototype_llm_explanation_resolved"
      }, context);
      application.currentStateId = nextStateId;
      current = getCurrentState(application);
      continue;
    }

    if (current.type === "submit") {
      recordSystemTransition(application, current.id, null, "prototype_application_submitted");
      void logInfo("workflow.application.submitted", {
        applicationId: application.id,
        fromStateId: current.id
      }, context);
      application.currentStateId = null;
      application.status = "submitted";
      current = null;
    }
  }

  saveApplication(application);
  return current;
}

function resolveBranchNextStateId(state) {
  const hostMissingRule = state.rules?.find((rule) => rule.id === "host_missing");
  const firstRule = state.rules?.[0];
  return hostMissingRule?.next || firstRule?.next || null;
}

function recordSystemTransition(application, fromStateId, toStateId, transitionReason) {
  application.transitions.push({
    fromStateId,
    toStateId,
    transitionReason,
    createdAt: new Date().toISOString()
  });
}

async function handleSelectVisa(response, sessionId, body, context) {
  const session = getSession(sessionId);
  if (!session) {
    await logWarn("visa.select.session_not_found", { sessionId }, context);
    return sendJson(response, 404, { error: "session_not_found" });
  }

  const visaType = await getVisaType(body.visaTypeId);
  if (!visaType || visaType.status !== "active") {
    await logWarn("visa.select.rejected", {
      sessionId,
      visaTypeId: body.visaTypeId,
      reason: "active_visa_type_required"
    }, context);
    return sendJson(response, 400, { error: "active_visa_type_required" });
  }

  const flow = await loadVisaFlow(visaType);
  const application = createApplication({ session, visaType, flow });
  await logInfo("visa.selected", {
    sessionId,
    applicationId: application.id,
    visaTypeId: visaType.id,
    visaTypeCode: visaType.code,
    startState: flow.startState
  }, context);

  return sendJson(response, 200, {
    sessionId: session.id,
    applicationId: application.id,
    currentAgent: session.currentAgent,
    handoff: {
      fromAgent: "recommendation",
      toAgent: "visa_specific",
      reason: "applicant_selected_visa_type"
    },
    currentState: resolveApplicantState(application, getCurrentState(application), context)
  });
}

async function handleSubmitState(response, applicationId, stateId, body, context) {
  const application = getApplication(applicationId);
  if (!application) {
    await logWarn("workflow.submit.application_not_found", { applicationId, stateId }, context);
    return sendJson(response, 404, { error: "application_not_found" });
  }

  const state = getCurrentState(application);
  if (!state || state.id !== stateId) {
    await logWarn("workflow.submit.state_mismatch", {
      applicationId,
      requestedStateId: stateId,
      currentStateId: state?.id
    }, context);
    return sendJson(response, 409, { error: "state_mismatch", currentState: state });
  }

  const nextStateId = state.next || state.onSuccess || null;
  const payload = body.payload || {};
  application.payloads = {
    ...(application.payloads || {}),
    [state.id]: payload
  };
  if (state.id === "travel_party") {
    applyTravelPartyPayload(application, payload);
  }
  application.transitions.push({
    fromStateId: state.id,
    toStateId: nextStateId,
    transitionReason: "prototype_payload_accepted",
    payload,
    createdAt: new Date().toISOString()
  });
  application.currentStateId = nextStateId;
  if (!nextStateId) {
    application.status = "submitted";
  }
  saveApplication(application);
  await logInfo("workflow.state.submitted", {
    applicationId: application.id,
    fromStateId: state.id,
    toStateId: nextStateId,
    payloadKeys: Object.keys(payload)
  }, context);

  const currentState = nextStateId ? resolveApplicantState(application, getCurrentState(application), context) : null;

  return sendJson(response, 200, {
    applicationId: application.id,
    fromStateId: state.id,
    toStateId: currentState?.id || nextStateId,
    transitionReason: "prototype_payload_accepted",
    currentState,
    status: application.status
  });
}

async function handleDocumentUpload(response, applicationId, body, context) {
  const application = getApplication(applicationId);
  if (!application) {
    await logWarn("document.upload.application_not_found", { applicationId }, context);
    return sendJson(response, 404, { error: "application_not_found" });
  }

  const state = getCurrentState(application);
  if (!state || state.type !== "document") {
    await logWarn("document.upload.unexpected", {
      applicationId,
      currentStateId: state?.id,
      currentStateType: state?.type
    }, context);
    return sendJson(response, 409, { error: "document_not_expected", currentState: state });
  }

  if (!body.fileName || !body.dataUrl) {
    await logWarn("document.upload.missing_file", { applicationId, stateId: state.id }, context);
    return sendJson(response, 400, { error: "document_file_required" });
  }

  const isDependentPassport = state.documentType === "dependent_passport";
  const isPrimaryPassportWithDependents = !isDependentPassport
    && (body.documentType || state.documentType) === "passport"
    && (application.dependents || []).length > 0;
  const nextStateId = state.onSuccess || state.next || null;
  const documentRecord = {
    documentType: body.documentType || state.documentType,
    baseDocumentType: state.baseDocumentType || state.documentType,
    fileName: body.fileName,
    contentType: body.contentType,
    size: body.size,
    dependentIndex: isDependentPassport ? state.dependentIndex : null,
    dependentId: isDependentPassport ? state.dependentId : null,
    uploadedAt: new Date().toISOString()
  };
  application.documents = [...(application.documents || []), documentRecord];
  if (isDependentPassport && application.dependents?.[state.dependentIndex]) {
    application.dependents[state.dependentIndex] = {
      ...application.dependents[state.dependentIndex],
      passportUploaded: true,
      passportFileName: body.fileName
    };
  }
  const toStateId = resolveDocumentNextStateId(application, state, nextStateId, isPrimaryPassportWithDependents, isDependentPassport);
  application.transitions.push({
    fromStateId: state.id,
    toStateId,
    transitionReason: "prototype_document_uploaded",
    document: documentRecord,
    createdAt: new Date().toISOString()
  });
  application.currentStateId = toStateId;
  if (!toStateId) {
    application.status = "submitted";
  }
  saveApplication(application);
  await logInfo("document.upload.accepted", {
    applicationId: application.id,
    fromStateId: state.id,
    toStateId,
    documentType: body.documentType || state.documentType,
    fileName: body.fileName,
    contentType: body.contentType,
    size: body.size
  }, context);

  const currentState = toStateId ? resolveApplicantState(application, getCurrentState(application), context) : null;

  return sendJson(response, 200, {
    applicationId: application.id,
    documentStatus: "uploaded",
    validationStatus: "prototype_accepted",
    fromStateId: state.id,
    toStateId: currentState?.id || toStateId,
    currentState,
    status: application.status
  });
}

function applyTravelPartyPayload(application, payload) {
  const withDependents = payload.travel_party === "with_dependents";
  const dependentCount = withDependents ? Math.max(0, Math.min(20, Number.parseInt(payload.dependent_count || "0", 10) || 0)) : 0;
  const names = String(payload.dependent_names || "")
    .split(",")
    .map((name) => name.trim())
    .filter(Boolean);
  application.travelParty = {
    type: withDependents ? "with_dependents" : "alone",
    dependentCount
  };
  application.dependents = Array.from({ length: dependentCount }, (_, index) => ({
    id: application.dependents?.[index]?.id || `dep_${randomUUID()}`,
    name: names[index] || `Dependent ${index + 1}`,
    passportUploaded: Boolean(application.dependents?.[index]?.passportUploaded),
    passportFileName: application.dependents?.[index]?.passportFileName || null
  }));
}

function resolveDocumentNextStateId(application, state, nextStateId, isPrimaryPassportWithDependents, isDependentPassport) {
  if (isPrimaryPassportWithDependents) {
    application.pendingDocumentContinuation = nextStateId;
    return "upload_dependent_passport_0";
  }

  if (isDependentPassport) {
    const nextDependentIndex = Number(state.dependentIndex) + 1;
    if (nextDependentIndex < (application.dependents || []).length) {
      return `upload_dependent_passport_${nextDependentIndex}`;
    }
    const continuation = application.pendingDocumentContinuation || nextStateId;
    delete application.pendingDocumentContinuation;
    return continuation;
  }

  return nextStateId;
}

function toApplicationSummary(application) {
  return {
    id: application.id,
    sessionId: application.sessionId,
    visaTypeId: application.visaTypeId,
    visaTypeCode: application.visaTypeCode,
    visaTypeName: application.visaTypeName,
    status: application.status,
    currentStateId: application.currentStateId,
    applicant: application.applicant || {},
    travelParty: application.travelParty || { type: null, dependentCount: 0 },
    dependents: application.dependents || [],
    payloads: application.payloads || {},
    documents: application.documents || [],
    transitions: application.transitions || [],
    createdAt: application.createdAt,
    updatedAt: application.updatedAt
  };
}

async function serveStatic(request, response) {
  const route = request.url === "/admin" ? "/admin.html" : request.url === "/chat" ? "/chat.html" : request.url;
  const safeRoute = route.split("?")[0].replaceAll("..", "");
  const allowed = new Set([
    "/chat.html",
    "/admin.html",
    "/chat.js",
    "/admin.js",
    "/styles.css",
    "/assets/hayya-color-logo.svg",
    "/assets/hayya-white-logo.svg"
  ]);
  if (!allowed.has(safeRoute) && safeRoute !== "/") {
    return sendJson(response, 404, { error: "not_found" });
  }
  const filePath = join(publicDir, safeRoute === "/" ? "chat.html" : safeRoute);
  let content;
  try {
    content = await readFile(filePath);
  } catch (error) {
    if (error.code === "ENOENT") {
      return sendJson(response, 404, { error: "not_found" });
    }
    throw error;
  }
  response.writeHead(200, { "Content-Type": contentType(filePath) });
  response.end(content);
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  if (!chunks.length) {
    return {};
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

function sendJson(response, status, payload) {
  response.writeHead(status, { "Content-Type": "application/json" });
  response.end(JSON.stringify(payload));
}

function redirect(response, location) {
  response.writeHead(302, { Location: location });
  response.end();
}

function contentType(path) {
  const extension = extname(path);
  if (extension === ".css") return "text/css";
  if (extension === ".js") return "text/javascript";
  if (extension === ".svg") return "image/svg+xml";
  if (extension === ".html") return "text/html";
  return "application/octet-stream";
}
