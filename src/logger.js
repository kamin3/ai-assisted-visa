import { appendFile, mkdir } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { config } from "./config.js";

const rootDir = dirname(dirname(fileURLToPath(import.meta.url)));
const logPath = join(rootDir, config.logging.filePath);

export function createRequestContext(request, service = "app") {
  const startedAt = Date.now();
  const requestId = request.headers["x-request-id"] || `req_${randomUUID()}`;
  return {
    requestId,
    service,
    method: request.method,
    url: request.url,
    startedAt,
    durationMs() {
      return Date.now() - startedAt;
    }
  };
}

export function logInfo(event, data = {}, context) {
  return writeLog("info", event, data, context);
}

export function logWarn(event, data = {}, context) {
  return writeLog("warn", event, data, context);
}

export function logError(event, error, data = {}, context) {
  return writeLog("error", event, {
    ...data,
    error: {
      name: error?.name,
      message: error?.message,
      stack: config.logging.includeStack ? error?.stack : undefined
    }
  }, context);
}

export function sanitizeLogData(data = {}) {
  return JSON.parse(JSON.stringify(data, redactValue));
}

async function writeLog(level, event, data = {}, context) {
  if (config.logging.level === "silent") {
    return;
  }

  const entry = sanitizeLogData({
    timestamp: new Date().toISOString(),
    level,
    event,
    requestId: context?.requestId,
    service: context?.service,
    method: context?.method,
    url: context?.url,
    durationMs: typeof context?.durationMs === "function" ? context.durationMs() : undefined,
    ...data
  });

  const line = `${JSON.stringify(entry)}\n`;
  if (config.logging.console) {
    const writer = level === "error" ? console.error : level === "warn" ? console.warn : console.log;
    writer(line.trim());
  }

  try {
    await mkdir(dirname(logPath), { recursive: true });
    await appendFile(logPath, line, "utf8");
  } catch (error) {
    console.warn(`Unable to write interaction log: ${error.message}`);
  }
}

function redactValue(key, value) {
  const lowerKey = String(key).toLowerCase();
  if (lowerKey.includes("apikey") || lowerKey.includes("api_key") || lowerKey.includes("authorization") || lowerKey.includes("password")) {
    return "[redacted]";
  }

  if (lowerKey === "dataurl" || lowerKey === "filedata" || lowerKey === "base64") {
    return value ? `[redacted:${String(value).length} chars]` : value;
  }

  if (lowerKey === "message" && typeof value === "string") {
    return value.length > config.logging.maxMessageLength
      ? `${value.slice(0, config.logging.maxMessageLength)}...`
      : value;
  }

  return value;
}
