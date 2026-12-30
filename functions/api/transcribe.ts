interface Env {
  AI: {
    run: (
      model: string,
      input: {
        audio: string;
        task?: "transcribe" | "translate";
        language?: string;
        vad_filter?: boolean;
        condition_on_previous_text?: boolean;
      }
    ) => Promise<{ text?: string; transcription_info?: { text?: string } }>;
  };
}

export const onRequestPost: PagesFunction<Env> = async ({ request, env }) => {
  try {
    if (!env.AI) {
      return Response.json({ error: "VOXORA's Cloudflare AI connection is not available." }, { status: 503 });
    }

    const body = await request.json() as { audio?: unknown; mimeType?: unknown };
    if (typeof body.audio !== "string" || !body.audio.trim()) {
      return Response.json({ error: "No audio was received. Please try recording again." }, { status: 400 });
    }
    if (body.audio.length > 8_000_000) {
      return Response.json({ error: "This audio segment is too large. Please record a shorter segment." }, { status: 413 });
    }
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(body.audio)) {
      return Response.json({ error: "The audio data is not valid. Please try again." }, { status: 400 });
    }

    const result = await env.AI.run("@cf/openai/whisper-large-v3-turbo", {
      audio: body.audio,
      task: "transcribe",
      vad_filter: true,
      condition_on_previous_text: false
    });

    const text = (result?.text || result?.transcription_info?.text || "").trim();
    return Response.json({ text });
  } catch {
    return Response.json({ error: "VOXORA could not transcribe that audio segment. Please try again." }, { status: 502 });
  }
};

export interface PagesFunction<Environment = unknown> {
  (context: { request: Request; env: Environment }): Promise<Response>;
}
