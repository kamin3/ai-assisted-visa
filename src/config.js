export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || "127.0.0.1",
  llmProvider: process.env.LLM_PROVIDER || "local",
  localLlm: {
    baseUrl: process.env.LOCAL_LLM_BASE_URL || "http://127.0.0.1:12434/engines/v1",
    apiKey: process.env.LOCAL_LLM_API_KEY || "local-dev-key",
    chatModel: process.env.LOCAL_LLM_CHAT_MODEL || "ai/qwen3:latest",
    visionModel: process.env.LOCAL_LLM_VISION_MODEL || "ai/qwen3:latest"
  },
  azureOpenAI: {
    endpoint: process.env.AZURE_OPENAI_ENDPOINT || "",
    apiKey: process.env.AZURE_OPENAI_API_KEY || "",
    apiVersion: process.env.AZURE_OPENAI_API_VERSION || "2025-01-01-preview",
    chatDeployment: process.env.AZURE_OPENAI_CHAT_DEPLOYMENT || "hayyat-chat",
    visionDeployment: process.env.AZURE_OPENAI_VISION_DEPLOYMENT || "hayyat-vision"
  },
  memory: {
    provider: process.env.MEMORY_PROVIDER || (process.env.REDIS_URL ? "redis" : "memory"),
    redisUrl: process.env.REDIS_URL || "",
    ttlSeconds: Number(process.env.MEMORY_TTL_SECONDS || 60 * 60 * 4),
    maxTurns: Number(process.env.MEMORY_MAX_TURNS || 8),
    keyPrefix: process.env.MEMORY_KEY_PREFIX || "hayyat:conversation:"
  },
  logging: {
    level: process.env.LOG_LEVEL || "info",
    console: process.env.LOG_TO_CONSOLE !== "false",
    filePath: process.env.LOG_FILE_PATH || "logs/interactions.jsonl",
    includeStack: process.env.LOG_INCLUDE_STACK === "true",
    maxMessageLength: Number(process.env.LOG_MAX_MESSAGE_LENGTH || 500)
  }
};
