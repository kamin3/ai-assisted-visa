import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const visaTypesPath = join(rootDir, "data", "visa-types.json");
const flowsPath = join(rootDir, "data", "flows.json");
const applicationsPath = join(rootDir, "data", "applications.json");
const generatedFlowsDir = join(rootDir, "data", "generated-flows");
const flowRoot = rootDir;

const sessions = new Map();
const applications = new Map(loadInitialApplications().map((application) => [application.id, application]));

export async function listVisaTypes() {
  return readJson(visaTypesPath, []);
}

export async function saveVisaTypes(visaTypes) {
  await writeJson(visaTypesPath, visaTypes);
}

export async function getVisaType(id) {
  const visaTypes = await listVisaTypes();
  return visaTypes.find((visaType) => visaType.id === id || visaType.code === id);
}

export async function listFlows() {
  return readJson(flowsPath, []);
}

export async function saveFlows(flows) {
  await writeJson(flowsPath, flows);
}

export async function getFlow(id) {
  const flows = await listFlows();
  return flows.find((f) => f.id === id);
}

export async function saveGeneratedVisaFlow(visaType, flowSchema) {
  const fileName = `${visaType.code}.flow.json`;
  const absolutePath = join(generatedFlowsDir, fileName);
  await writeJson(absolutePath, flowSchema);
  return `data/generated-flows/${fileName}`;
}

export async function loadVisaFlow(visaType) {
  return readJson(join(flowRoot, visaType.flowPath), null);
}

export function createSession({ language = "en", greeting }) {
  const id = `session_${randomUUID()}`;
  const session = {
    id,
    language,
    currentAgent: "recommendation",
    messages: [
      {
        sender: "assistant",
        agent: "recommendation",
        message: greeting,
        createdAt: new Date().toISOString()
      }
    ],
    facts: {},
    applicationId: null,
    createdAt: new Date().toISOString()
  };
  sessions.set(id, session);
  return session;
}

export function getSession(id) {
  return sessions.get(id);
}

export function saveSession(session) {
  sessions.set(session.id, session);
}

export function createApplication({ session, visaType, flow }) {
  const application = {
    id: `app_${randomUUID()}`,
    sessionId: session.id,
    visaTypeId: visaType.id,
    visaTypeCode: visaType.code,
    visaTypeName: visaType.name,
    flowVersion: 1,
    currentStateId: "travel_party",
    workflowStartStateId: flow.startState,
    flow,
    status: "in_progress",
    applicant: {
      facts: session.facts || {}
    },
    travelParty: {
      type: null,
      dependentCount: 0
    },
    dependents: [],
    payloads: {},
    documents: [],
    transitions: [],
    createdAt: new Date().toISOString()
  };
  session.applicationId = application.id;
  session.currentAgent = "visa_specific";
  saveSession(session);
  saveApplication(application);
  return application;
}

export function getApplication(id) {
  return applications.get(id);
}

export function saveApplication(application) {
  application.updatedAt = new Date().toISOString();
  applications.set(application.id, application);
  persistApplications();
}

export function listApplications() {
  applications.clear();
  for (const application of loadInitialApplications()) {
    applications.set(application.id, application);
  }
  return [...applications.values()].sort((left, right) => String(right.createdAt).localeCompare(String(left.createdAt)));
}

export function getCurrentState(application) {
  if (application.currentStateId === "travel_party") {
    return buildTravelPartyState(application.workflowStartStateId || application.flow.startState);
  }

  if (application.currentStateId?.startsWith("upload_dependent_passport_")) {
    const dependentIndex = Number(application.currentStateId.replace("upload_dependent_passport_", ""));
    const dependent = application.dependents?.[dependentIndex] || {};
    const label = dependent.name ? `${dependent.name}'s passport` : `Dependent ${dependentIndex + 1} passport`;
    return {
      id: application.currentStateId,
      type: "document",
      title: {
        en: `Upload ${label}`,
        ar: "تحميل جواز سفر المرافق"
      },
      documentType: "dependent_passport",
      baseDocumentType: "passport",
      required: true,
      dependentIndex,
      dependentId: dependent.id,
      onSuccess: application.pendingDocumentContinuation || application.workflowStartStateId || null
    };
  }

  return application.flow.states.find((state) => state.id === application.currentStateId);
}

function buildTravelPartyState(next) {
  return {
    id: "travel_party",
    type: "form",
    title: {
      en: "Who is travelling?",
      ar: "من سيسافر؟"
    },
    fields: [
      {
        key: "travel_party",
        type: "select",
        required: true,
        label: {
          en: "Are you applying only for yourself or with dependents?",
          ar: "هل تقدم لنفسك فقط أم مع مرافقين؟"
        },
        options: ["alone", "with_dependents"],
        subFields: [
          {
            showWhen: {
              field: "travel_party",
              equals: "with_dependents"
            },
            fields: [
              {
                key: "dependent_count",
                type: "number",
                required: true,
                label: {
                  en: "How many dependents?",
                  ar: "كم عدد المرافقين؟"
                }
              },
              {
                key: "dependent_names",
                type: "text",
                required: false,
                label: {
                  en: "Dependent names, separated by commas",
                  ar: "أسماء المرافقين، مفصولة بفواصل"
                }
              }
            ]
          }
        ]
      }
    ],
    next
  };
}

function loadInitialApplications() {
  try {
    if (!existsSync(applicationsPath)) {
      return [];
    }
    const applications = JSON.parse(readFileSync(applicationsPath, "utf8"));
    return Array.isArray(applications) ? applications : [];
  } catch {
    return [];
  }
}

function persistApplications() {
  mkdirSync(dirname(applicationsPath), { recursive: true });
  writeFileSync(applicationsPath, `${JSON.stringify([...applications.values()], null, 2)}\n`, "utf8");
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") {
      return fallback;
    }
    throw error;
  }
}

async function writeJson(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}
