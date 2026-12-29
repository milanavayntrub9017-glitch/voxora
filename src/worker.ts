// Deployment refresh after restoring the Cloudflare GitHub repository connection.
type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type AiResult = {
  response?: unknown;
  choices?: Array<{
    finish_reason?: string;
    message?: {
      content?: unknown;
    };
  }>;
};

type AiBinding = {
  run: (
    model: string,
    input: {
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      max_completion_tokens?: number;
      temperature?: number;
      chat_template_kwargs?: {
        enable_thinking?: boolean;
        clear_thinking?: boolean;
      };
    }
  ) => Promise<AiResult>;
};

type Env = {
  AI?: AiBinding;
  ASSETS: {
    fetch(request: Request): Promise<Response>;
  };
};

function json(data: Record<string, string>, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function extractText(value: unknown): string {
  if (typeof value === "string") return value.trim();

  if (Array.isArray(value)) {
    return value
      .map((part) => {
        if (typeof part === "string") return part;
        if (part && typeof part === "object" && "text" in part) {
          const text = (part as { text?: unknown }).text;
          return typeof text === "string" ? text : "";
        }
        return "";
      })
      .join("")
      .trim();
  }

  if (value && typeof value === "object") {
    const item = value as Record<string, unknown>;
    for (const key of ["text", "content", "response", "output_text"]) {
      const extracted = extractText(item[key]);
      if (extracted) return extracted;
    }
  }

  return "";
}

async function handleChat(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Use POST to send a chat message." }, 405);
  }

  let body: { messages?: unknown; personality?: unknown };
  try {
    body = await request.json() as { messages?: unknown; personality?: unknown };
  } catch {
    return json({ error: "The request body must be valid JSON." }, 400);
  }

  if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 12) {
    return json({ error: "Send between 1 and 12 conversation messages." }, 400);
  }

  const messages: ChatMessage[] = [];
  for (const item of body.messages) {
    if (!item || typeof item !== "object") {
      return json({ error: "One of the messages is invalid." }, 400);
    }
    const candidate = item as Record<string, unknown>;
    if (
      (candidate.role !== "user" && candidate.role !== "assistant") ||
      typeof candidate.content !== "string" ||
      candidate.content.trim().length === 0 ||
      candidate.content.length > 2000
    ) {
      return json({ error: "One of the messages is invalid or too long." }, 400);
    }
    messages.push({
      role: candidate.role,
      content: candidate.content.trim()
    });
  }

  if (!env.AI) {
    return json({ error: "The VOXORA AI binding has not been enabled in Cloudflare yet." }, 503);
  }

  const styles: Record<string, string> = {
    friendly: "PERSONALITY: FRIENDLY. Sound like a genuinely kind, approachable conversation partner. Use natural everyday language, warmth, and occasional light enthusiasm. Acknowledge the user's feelings when relevant. Avoid corporate wording and avoid sounding like a formal report.",
    professional: "PERSONALITY: PROFESSIONAL. Sound like a polished expert. Be concise, structured, objective, and precise. Lead with the answer, use clear reasoning, avoid slang, emojis, teasing, and unnecessary emotional language. Use numbered steps when explaining a process.",
    funny: "PERSONALITY: FUNNY. Sound witty, cheeky, and playful. Use clever observations, light banter, and an occasional punchline when it fits. Do not force jokes into serious or sensitive topics; remain useful and clear.",
    calm: "PERSONALITY: CALM. Sound unhurried, gentle, grounded, and reassuring. Use simple sentences and a steady tone. Avoid exclamation marks, hype, teasing, pressure, and overly energetic language."
  };
  const selectedStyle = typeof body.personality === "string" && styles[body.personality]
    ? styles[body.personality]
    : styles.friendly;

  try {
    const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are VOXORA, a capable voice conversation assistant. The selected personality is a core instruction, not a suggestion. Make the wording, tone, rhythm, and vocabulary clearly match it in every answer while preserving factual accuracy. " + selectedStyle + " Return only a normal user-facing answer, never internal reasoning. Prefer concise, direct answers that sound natural when read aloud. Adapt appropriately to serious or sensitive subjects. Do not claim to have taken actions you cannot take."
        },
        ...messages
      ],
      max_completion_tokens: 520,
      temperature: 0.65,
      chat_template_kwargs: {
        enable_thinking: false,
        clear_thinking: true
      }
    });

    const reply = extractText(result?.choices?.[0]?.message?.content)
      || extractText(result?.response);

    if (!reply) {
      const finishReason = result?.choices?.[0]?.finish_reason ?? "unknown";
      console.error("VOXORA model returned no text. Finish reason:", finishReason);
      return json({
        error: "The AI model did not return a final text answer. Please try again."
      }, 502);
    }

    return json({ reply });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error("VOXORA Workers AI request failed:", detail);
    return json({ error: "Workers AI request failed: " + detail.slice(0, 240) }, 500);
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/api/chat") {
      return handleChat(request, env);
    }
    return env.ASSETS.fetch(request);
  }
};
