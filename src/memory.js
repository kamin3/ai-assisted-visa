import net from "node:net";
import { URL } from "node:url";
import { config } from "./config.js";

const localMemory = new Map();
let redisClientPromise = null;

export async function getConversationMemory(sessionId) {
  const stored = await readMemory(sessionId);
  return stored || createEmptyMemory();
}

export async function appendConversationMemory(session, { applicantMessage, assistantMessage, recommendations = [] } = {}) {
  const memory = await getConversationMemory(session.id);
  memory.language = session.language;
  memory.currentAgent = session.currentAgent;
  memory.applicationId = session.applicationId;
  memory.facts = { ...memory.facts, ...session.facts };
  memory.recommendations = recommendations.map((recommendation) => ({
    visaTypeId: recommendation.visaTypeId,
    name: recommendation.name,
    reason: recommendation.reason
  }));

  if (applicantMessage) {
    memory.recentTurns.push({
      sender: "applicant",
      message: applicantMessage,
      createdAt: new Date().toISOString()
    });
  }

  if (assistantMessage) {
    memory.recentTurns.push({
      sender: "assistant",
      message: assistantMessage,
      createdAt: new Date().toISOString()
    });
  }

  memory.recentTurns = memory.recentTurns.slice(-config.memory.maxTurns);
  memory.summary = summarizeMemory(memory);
  memory.updatedAt = new Date().toISOString();
  await writeMemory(session.id, memory);
  return memory;
}

export function formatMemoryForPrompt(memory) {
  if (!memory) {
    return "No prior memory yet.";
  }

  const recentTurns = memory.recentTurns
    .map((turn) => `${turn.sender}: ${turn.message}`)
    .join("\n");

  return `
Conversation memory:
- Summary: ${memory.summary || "New conversation."}
- Known facts: ${JSON.stringify(memory.facts || {})}
- Current agent: ${memory.currentAgent || "recommendation"}
- Application ID exists: ${memory.applicationId ? "yes" : "no"}
- Recent turns:
${recentTurns || "No recent turns yet."}
`.trim();
}

function createEmptyMemory() {
  return {
    summary: "",
    facts: {},
    recentTurns: [],
    recommendations: [],
    currentAgent: "recommendation",
    applicationId: null,
    language: "en",
    updatedAt: new Date().toISOString()
  };
}

function summarizeMemory(memory) {
  const parts = [];

  if (memory.facts?.nationality) {
    parts.push(`nationality: ${memory.facts.nationality}`);
  }
  if (memory.facts?.residency_country || memory.facts?.residencyCountry) {
    parts.push(`residency: ${memory.facts.residency_country || memory.facts.residencyCountry}`);
  }
  if (memory.facts?.purposeOfVisit || memory.facts?.purpose_of_visit) {
    parts.push(`purpose: ${memory.facts.purposeOfVisit || memory.facts.purpose_of_visit}`);
  }
  if (memory.recommendations?.length) {
    parts.push(`last recommendation: ${memory.recommendations.map((item) => item.name?.en).filter(Boolean).join(", ")}`);
  }
  if (memory.applicationId) {
    parts.push("application started");
  }

  return parts.length ? parts.join("; ") : "New conversation; still gathering visa intent.";
}

async function readMemory(sessionId) {
  if (config.memory.provider === "redis") {
    const redis = await getRedisClient();
    if (redis) {
      const raw = await redis.command(["GET", memoryKey(sessionId)]);
      return raw ? JSON.parse(raw) : null;
    }
  }

  return localMemory.get(sessionId) || null;
}

async function writeMemory(sessionId, memory) {
  if (config.memory.provider === "redis") {
    const redis = await getRedisClient();
    if (redis) {
      await redis.command(["SET", memoryKey(sessionId), JSON.stringify(memory), "EX", String(config.memory.ttlSeconds)]);
      return;
    }
  }

  localMemory.set(sessionId, memory);
}

function memoryKey(sessionId) {
  return `${config.memory.keyPrefix}${sessionId}`;
}

async function getRedisClient() {
  if (!config.memory.redisUrl) {
    return null;
  }

  if (!redisClientPromise) {
    redisClientPromise = createRedisClient(config.memory.redisUrl).catch((error) => {
      console.warn(`Redis memory unavailable, using in-memory fallback: ${error.message}`);
      redisClientPromise = null;
      return null;
    });
  }

  return redisClientPromise;
}

async function createRedisClient(redisUrl) {
  const parsed = new URL(redisUrl);
  const socket = net.createConnection({
    host: parsed.hostname || "127.0.0.1",
    port: Number(parsed.port || 6379)
  });

  await onceSocket(socket, "connect");

  const client = new RespClient(socket);
  if (parsed.password) {
    await client.command(["AUTH", parsed.password]);
  }
  await client.command(["PING"]);
  return client;
}

function onceSocket(socket, event) {
  return new Promise((resolve, reject) => {
    socket.once(event, resolve);
    socket.once("error", reject);
  });
}

class RespClient {
  constructor(socket) {
    this.socket = socket;
    this.buffer = "";
    this.pending = [];
    socket.setEncoding("utf8");
    socket.on("data", (chunk) => {
      this.buffer += chunk;
      this.flush();
    });
    socket.on("error", (error) => {
      while (this.pending.length) {
        this.pending.shift().reject(error);
      }
    });
  }

  command(parts) {
    return new Promise((resolve, reject) => {
      this.pending.push({ resolve, reject });
      this.socket.write(encodeCommand(parts));
    });
  }

  flush() {
    while (this.pending.length) {
      const parsed = parseResp(this.buffer);
      if (!parsed) {
        return;
      }
      this.buffer = this.buffer.slice(parsed.offset);
      const pending = this.pending.shift();
      if (parsed.error) {
        pending.reject(new Error(parsed.value));
      } else {
        pending.resolve(parsed.value);
      }
    }
  }
}

function encodeCommand(parts) {
  return `*${parts.length}\r\n${parts.map((part) => {
    const value = String(part);
    return `$${Buffer.byteLength(value)}\r\n${value}\r\n`;
  }).join("")}`;
}

function parseResp(buffer) {
  if (!buffer.length) {
    return null;
  }

  const type = buffer[0];
  const lineEnd = buffer.indexOf("\r\n");
  if (lineEnd < 0) {
    return null;
  }

  const line = buffer.slice(1, lineEnd);
  if (type === "+") {
    return { value: line, offset: lineEnd + 2 };
  }
  if (type === "-") {
    return { error: true, value: line, offset: lineEnd + 2 };
  }
  if (type === ":") {
    return { value: Number(line), offset: lineEnd + 2 };
  }
  if (type === "$") {
    const length = Number(line);
    if (length === -1) {
      return { value: null, offset: lineEnd + 2 };
    }
    const start = lineEnd + 2;
    const end = start + length;
    if (buffer.length < end + 2) {
      return null;
    }
    return { value: buffer.slice(start, end), offset: end + 2 };
  }

  throw new Error(`Unsupported Redis response type: ${type}`);
}
