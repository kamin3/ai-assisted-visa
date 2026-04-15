import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";
import { createRequestContext, logError, logInfo, logWarn } from "./logger.js";
import { listApplications, listVisaTypes, saveVisaTypes, listFlows, saveFlows, getFlow, loadVisaFlow, saveGeneratedVisaFlow } from "./store.js";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const publicDir = join(rootDir, "public");
const adminPort = Number(process.env.ADMIN_PORT || 3001);
const chatAppUrl = process.env.CHAT_APP_URL || "http://127.0.0.1:3010/chat";

const server = createServer(async (request, response) => {
  const context = createRequestContext(request, "admin-panel");
  response.setHeader("X-Request-ID", context.requestId);
  try {
    await logInfo("request.start", {}, context);
    if (request.url === "/" && request.method === "GET") {
      await logInfo("request.redirect", { location: "/admin" }, context);
      return redirect(response, "/admin");
    }

    if (request.url === "/api/health" && request.method === "GET") {
      return sendJson(response, 200, {
        ok: true,
        service: "admin",
        port: adminPort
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
      await logInfo("admin.visa_type.created", {
        visaTypeId: visaType.id,
        visaTypeCode: visaType.code,
        status: visaType.status
      }, context);
      return sendJson(response, 201, { visaType });
    }

    if (request.url === "/api/flows" && request.method === "GET") {
      return sendJson(response, 200, { flows: await listFlows() });
    }

    if (request.url === "/api/flows" && request.method === "POST") {
      const body = await readBody(request);
      const flows = await listFlows();
      const flow = {
        id: `flow_${randomUUID()}`,
        name: body.name || "Untitled Flow",
        flow: body.flow || {}
      };
      flows.push(flow);
      await saveFlows(flows);
      await logInfo("admin.flow.created", { flowId: flow.id, name: flow.name }, context);
      return sendJson(response, 201, { flow });
    }

    const flowMatch = request.url?.match(/^\/api\/flows\/([^/]+)$/);
    if (flowMatch && request.method === "GET") {
      const found = await getFlow(flowMatch[1]);
      if (!found) return sendJson(response, 404, { error: "flow_not_found" });
      return sendJson(response, 200, { flow: found });
    }

    if (flowMatch && request.method === "PUT") {
      const body = await readBody(request);
      const flows = await listFlows();
      const index = flows.findIndex((f) => f.id === flowMatch[1]);
      if (index < 0) return sendJson(response, 404, { error: "flow_not_found" });
      flows[index] = { ...flows[index], name: body.name || flows[index].name, flow: body.flow || flows[index].flow };
      await saveFlows(flows);
      await logInfo("admin.flow.updated", { flowId: flows[index].id }, context);
      return sendJson(response, 200, { flow: flows[index] });
    }

    if (flowMatch && request.method === "DELETE") {
      const flows = await listFlows();
      await saveFlows(flows.filter((f) => f.id !== flowMatch[1]));
      await logInfo("admin.flow.deleted", { flowId: flowMatch[1] }, context);
      return sendJson(response, 200, { ok: true });
    }

    const visaTypeFlowMatch = request.url?.match(/^\/api\/visa-types\/([^/]+)\/flow$/);
    if (visaTypeFlowMatch && request.method === "GET") {
      const visaTypes = await listVisaTypes();
      const visaType = visaTypes.find((item) => item.id === visaTypeFlowMatch[1] || item.code === visaTypeFlowMatch[1]);
      if (!visaType) {
        await logWarn("admin.visa_flow.get_not_found", { visaTypeId: visaTypeFlowMatch[1] }, context);
        return sendJson(response, 404, { error: "visa_type_not_found" });
      }
      return sendJson(response, 200, { visaType, flow: await loadVisaFlow(visaType) });
    }

    if (visaTypeFlowMatch && request.method === "PUT") {
      const body = await readBody(request);
      const visaTypes = await listVisaTypes();
      const index = visaTypes.findIndex((item) => item.id === visaTypeFlowMatch[1] || item.code === visaTypeFlowMatch[1]);
      if (index < 0) {
        await logWarn("admin.visa_flow.save_not_found", { visaTypeId: visaTypeFlowMatch[1] }, context);
        return sendJson(response, 404, { error: "visa_type_not_found" });
      }

      const flowSchema = body.flowSchema || body.flow || {};
      const validation = validateFlowSchema(flowSchema);
      if (!validation.ok) {
        await logWarn("admin.visa_flow.validation_failed", {
          visaTypeId: visaTypeFlowMatch[1],
          errors: validation.errors
        }, context);
        return sendJson(response, 400, { error: "invalid_flow_schema", details: validation.errors });
      }

      const flowPath = await saveGeneratedVisaFlow(visaTypes[index], flowSchema);
      visaTypes[index] = { ...visaTypes[index], flowPath };
      await saveVisaTypes(visaTypes);
      await logInfo("admin.visa_flow.saved", {
        visaTypeId: visaTypes[index].id,
        visaTypeCode: visaTypes[index].code,
        flowPath,
        stateCount: flowSchema.states.length
      }, context);
      return sendJson(response, 200, { visaType: visaTypes[index], flow: flowSchema });
    }

    const visaTypeMatch = request.url?.match(/^\/api\/visa-types\/([^/]+)$/);
    if (visaTypeMatch && request.method === "PATCH") {
      const body = await readBody(request);
      const visaTypes = await listVisaTypes();
      const index = visaTypes.findIndex((visaType) => visaType.id === visaTypeMatch[1]);
      if (index < 0) {
        await logWarn("admin.visa_type.update_not_found", { visaTypeId: visaTypeMatch[1] }, context);
        return sendJson(response, 404, { error: "visa_type_not_found" });
      }
      const before = visaTypes[index];
      visaTypes[index] = { ...visaTypes[index], ...body };
      await saveVisaTypes(visaTypes);
      await logInfo("admin.visa_type.updated", {
        visaTypeId: visaTypes[index].id,
        visaTypeCode: visaTypes[index].code,
        beforeStatus: before.status,
        afterStatus: visaTypes[index].status,
        changedKeys: Object.keys(body)
      }, context);
      return sendJson(response, 200, { visaType: visaTypes[index] });
    }

    if (visaTypeMatch && request.method === "DELETE") {
      const visaTypes = await listVisaTypes();
      await saveVisaTypes(visaTypes.filter((visaType) => visaType.id !== visaTypeMatch[1]));
      await logInfo("admin.visa_type.deleted", { visaTypeId: visaTypeMatch[1] }, context);
      return sendJson(response, 200, { ok: true });
    }

    return serveStatic(request, response, context);
  } catch (error) {
    await logError("request.error", error, {}, context);
    sendJson(response, 500, { error: "internal_server_error", message: error.message });
  } finally {
    await logInfo("request.finish", { statusCode: response.statusCode }, context);
  }
});

server.listen(adminPort, config.host, () => {
  console.log(`Admin panel running at http://${config.host}:${adminPort}/admin`);
});

async function serveStatic(request, response, context) {
  const routePath = request.url.split("?")[0];
  let route = routePath === "/admin" ? "/admin.html" : request.url;
  if (routePath === "/flow-builder") route = "/flow-builder.html";
  if (routePath === "/applications") route = "/applications.html";
  const safeRoute = route.split("?")[0].replaceAll("..", "");
  const allowed = new Set([
    "/admin.html", "/admin.js",
    "/flow-builder.html", "/flow-builder.js",
    "/applications.html", "/applications.js",
    "/styles.css",
    "/assets/hayya-color-logo.svg", "/assets/hayya-white-logo.svg"
  ]);
  if (!allowed.has(safeRoute)) {
    await logWarn("static.not_found", { path: safeRoute }, context);
    return sendJson(response, 404, { error: "not_found" });
  }

  let content = await readFile(join(publicDir, safeRoute), "utf8");
  if (safeRoute === "/admin.html") {
    content = content.replace(
      '<script src="/admin.js" type="module"></script>',
      `<script>window.ADMIN_CONFIG = ${JSON.stringify({ chatUrl: chatAppUrl })};</script>\n    <script src="/admin.js" type="module"></script>`
    );
  }
  response.writeHead(200, { "Content-Type": contentType(safeRoute) });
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

function validateFlowSchema(flowSchema) {
  const errors = [];
  if (!flowSchema || typeof flowSchema !== "object") {
    errors.push("Flow must be a JSON object.");
  }
  if (!flowSchema.schemaVersion) {
    errors.push("schemaVersion is required.");
  }
  if (!flowSchema.visaTypeCode) {
    errors.push("visaTypeCode is required.");
  }
  if (!flowSchema.startState) {
    errors.push("startState is required.");
  }
  if (!Array.isArray(flowSchema.states) || flowSchema.states.length === 0) {
    errors.push("states must contain at least one state.");
  }
  const stateIds = new Set((flowSchema.states || []).map((state) => state.id));
  if (flowSchema.startState && !stateIds.has(flowSchema.startState)) {
    errors.push(`startState '${flowSchema.startState}' does not exist in states.`);
  }
  for (const state of flowSchema.states || []) {
    if (!state.id) errors.push("Every state must have an id.");
    if (!state.type) errors.push(`State '${state.id || "unknown"}' must have a type.`);
    for (const nextKey of ["next", "onSuccess", "onFailure"]) {
      if (state[nextKey] && !stateIds.has(state[nextKey])) {
        errors.push(`State '${state.id}' references missing ${nextKey} '${state[nextKey]}'.`);
      }
    }
    for (const rule of state.rules || []) {
      if (rule.next && !stateIds.has(rule.next)) {
        errors.push(`State '${state.id}' rule '${rule.id}' references missing next '${rule.next}'.`);
      }
    }
  }
  return { ok: errors.length === 0, errors };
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
