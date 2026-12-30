interface Env {
  AI: {
    run: (
      model: string,
      input: {
        messages: Array<{ role: "system" | "user"; content: string }>;
        max_tokens?: number;
        temperature?: number;
      }
    ) => Promise<{ response?: string }>;
  };
}

type CoachContext = {
  callerName?: unknown;
  yourName?: unknown;
  aboutYou?: unknown;
  aboutCaller?: unknown;
  dynamics?: unknown;
  topic?: unknown;
  language?: unknown;
  opening?: unknown;
  briefing?: unknown;
};

function clean(value: unknown, limit: number): string {
  return typeof value === "string" ? value.trim().slice(0, limit) : "";
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    const body = await request.json() as { transcript?: unknown; callContext?: CoachContext };
    const transcript = clean(body.transcript, 8000);
    if (!transcript) {
      return Response.json({ error: "Capture some conversation first, then request a suggestion." }, { status: 400 });
    }
    if (!env.AI) {
      return Response.json({ error: "VOXORA's Cloudflare AI connection is not available." }, { status: 503 });
    }

    const context = body.callContext || {};
    const entries: Array<[string, unknown, number]> = [
      ["Caller", context.callerName, 120],
      ["User's name", context.yourName, 120],
      ["About the user", context.aboutYou, 900],
      ["About the caller", context.aboutCaller, 900],
      ["Relationship dynamics", context.dynamics, 400],
      ["Conversation topic", context.topic, 1000],
      ["Preferred language", context.language, 100],
      ["Suggested opening", context.opening, 180],
      ["Earlier screenshot briefing", context.briefing, 1400]
    ];
    const background = entries
      .map(([label, value, limit]) => [label, clean(value, limit)] as const)
      .filter(([, value]) => Boolean(value))
      .map(([label, value]) => label + ": " + value)
      .join("\n");

    const result = await env.AI.run("@cf/zai-org/glm-4.7-flash", {
      messages: [
        {
          role: "system",
          content: "You are VOXORA Live Coach. Help the user respond naturally to the conversation they are hearing. Give one practical, concise suggestion that sounds human and fits the user's speaking style. The newest lines in the live transcript are the main source of truth. Earlier transcript lines and saved caller or screenshot context are supporting background only; never let old context override what is being said now. Do not invent facts, feelings, promises or plans. If the conversation is unclear, suggest a simple clarifying question. Do not pretend you are participating in the conversation or speaking for the user. Return only the suggested words, without labels, quotation marks or explanation." +
            (background ? "\n\nOPTIONAL BACKGROUND — use only if relevant to the live transcript:\n" + background : "")
        },
        { role: "user", content: "Suggest a natural response to this live conversation transcript:\n\n" + transcript }
      ],
      max_tokens: 180,
      temperature: 0.65
    });

    const reply = result?.response?.trim();
    if (!reply) {
      return Response.json({ error: "VOXORA could not prepare a suggestion. Please try again." }, { status: 502 });
    }
    return Response.json({ reply });
  } catch {
    return Response.json({ error: "VOXORA could not process the live conversation. Please try again." }, { status: 500 });
  }
};

export interface PagesFunction<Environment = unknown> {
  (context: { request: Request; env: Environment }): Promise<Response>;
}
