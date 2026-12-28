interface Env {
  AI: {
    run: (
      model: string,
      input: {
        messages: Array<{ role: "system" | "user" | "assistant"; content: string }>;
        max_tokens?: number;
        temperature?: number;
      }
    ) => Promise<{ response?: string }>;
  };
}

type ChatMessage = {
  role: "user" | "assistant";
  content: string;
};

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const body = await request.json() as { messages?: ChatMessage[] };
    if (!Array.isArray(body.messages) || body.messages.length === 0 || body.messages.length > 12) {
      return Response.json({ error: "Send between 1 and 12 conversation messages." }, { status: 400 });
    }

    const messages: ChatMessage[] = [];
    for (const item of body.messages) {
      if (
        !item ||
        (item.role !== "user" && item.role !== "assistant") ||
        typeof item.content !== "string" ||
        item.content.trim().length === 0 ||
        item.content.length > 2000
      ) {
        return Response.json({ error: "One of the messages is invalid or too long." }, { status: 400 });
      }
      messages.push({ role: item.role, content: item.content.trim() });
    }

    if (!env.AI) {
      return Response.json({ error: "The VOXORA AI binding has not been enabled in Cloudflare yet." }, { status: 503 });
    }

    const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are VOXORA, a warm, thoughtful, capable voice conversation assistant. Speak naturally and clearly. Keep most answers concise unless the user asks for detail. Ask a helpful follow-up when appropriate. Do not claim to have taken actions you cannot take."
        },
        ...messages
      ],
      max_tokens: 700,
      temperature: 0.7
    });

    const reply = result?.response?.trim();
    if (!reply) {
      return Response.json({ error: "The AI model returned an empty response. Please try again." }, { status: 502 });
    }

    return Response.json({ reply });
  } catch {
    return Response.json({ error: "VOXORA could not process that message. Please try again." }, { status: 500 });
  }
};

export interface PagesFunction<Environment = unknown> {
  (context: {
    request: Request;
    env: Environment;
  }): Promise<Response>;
}
