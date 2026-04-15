import { config } from "./config.js";

const HAYYAT_SYSTEM_PROMPT = `
You are Hayyat, a warm and precise Qatar visa application assistant.
Your scope is only Qatar-related visas, entry permits, accommodation requirements, and Qatar visa application processes.
If the applicant asks about any other country, politely say you specialize in Qatar visa journeys and can help if their travel is to Qatar.
You help applicants in natural Arabic or English.
You do not approve or reject visa applications.
You do not invent legal requirements.
You explain the deterministic state-machine result in friendly language.
Sound like a helpful human guide, not a workflow engine.
Never mention internal words like deterministic, state machine, payload, API, JSON, node, rule engine, or active visa list.
Do not expose visa codes unless the applicant asks for technical details.
Do not use markdown formatting.
Do not use emoji.
Use careful wording like "looks suitable" or "may be the right option"; do not say a visa is guaranteed or approved.
Keep replies concise, friendly, and specific to the applicant's last message.
Ask one useful next question or offer one clear next action.
`.trim();

export async function generateHayyatReply(messages, options = {}) {
  if (config.llmProvider === "azure") {
    return generateAzureReply(messages, options);
  }

  return generateLocalReply(messages, options);
}

async function generateLocalReply(messages, options = {}) {
  const payload = {
    model: options.model || config.localLlm.chatModel,
    stream: false,
    messages: [
      { role: "system", content: options.systemPrompt || HAYYAT_SYSTEM_PROMPT },
      ...messages
    ],
    temperature: options.temperature ?? 0.4
  };

  const response = await fetch(`${config.localLlm.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.localLlm.apiKey}`
    },
    body: JSON.stringify(payload)
  });

  if (!response.ok) {
    throw new Error(`Local LLM request failed with ${response.status}`);
  }

  const data = await response.json();
  return data.choices?.[0]?.message?.content?.trim() || "";
}

async function generateAzureReply() {
  throw new Error("Azure OpenAI provider is reserved for the next integration phase.");
}

export function buildGreeting(language = "en") {
  if (language === "ar") {
    return "مرحباً، أنا حيّات. أنا متخصصة في تأشيرات قطر ويمكنني مساعدتك في اختيار التأشيرة المناسبة وإرشادك خلال خطوات التقديم.";
  }

  return "Hello, I am Hayyat. I specialize in Qatar visas and can help you find the right visa and guide you through the application steps.";
}
