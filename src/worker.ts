// Deployment refresh after restoring the Cloudflare GitHub repository connection.
type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

type AiBinding = {
  run: (
    model: string,
    input: {
      messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
      max_tokens?: number;
      temperature?: number;
    }
  ) => Promise<{
    response?: string;
    choices?: Array<{
      message?: { content?: string | Array<{ type?: string; text?: string }> };
    }>;
  }>;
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

async function handleChat(request: Request, env: Env): Promise<Response> {
  if (request.method !== "POST") {
    return json({ error: "Use POST to send a chat message." }, 405);
  }

  let body: { messages?: unknown; personality?: unknown };
  try {
    body = await request.json() as { messages?: unknown };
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
    friendly: "Be warm, friendly, and natural, like a thoughtful conversation partner.",
    professional: "Be professional, precise, and organised while remaining approachable.",
    funny: "Be playful and witty when appropriate, but never force jokes or sacrifice clarity.",
    calm: "Be calm, gentle, patient, and reassuring without sounding overly sentimental."
  };
  const selectedStyle = typeof body.personality === "string" && styles[body.personality]
    ? styles[body.personality]
    : styles.friendly;

  try {
    const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are VOXORA, a capable voice conversation assistant. " + selectedStyle + " Speak naturally and clearly. Prefer concise, direct answers that sound good when read aloud. Avoid unnecessary introductions and repetition. Ask a helpful follow-up only when it genuinely helps. Do not claim to have taken actions you cannot take."
        },
        ...messages
      ],
      max_tokens: 520,
      temperature: 0.65
    });

    const messageContent = result?.choices?.[0]?.message?.content;
    const choiceText = Array.isArray(messageContent)
      ? messageContent.map((part) => part.text ?? "").join("")
      : messageContent;
    const reply = (result?.response ?? choiceText ?? "").trim();
    if (!reply) {
      console.error("VOXORA model returned an unexpected response shape:", JSON.stringify(result).slice(0, 1200));
      return json({ error: "The AI model returned no readable text. Please try again." }, 502);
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
