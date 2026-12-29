type EngineProgress = {
  models: string[];
  loaded: number;
  total: number;
  fetched: number;
};

type ZonosEngineModule = {
  engine: {
    init: (progress: (value: EngineProgress) => void, options?: { base?: string; cache?: boolean }) => Promise<void>;
    onEncoderProgress: (callback: (value: EngineProgress) => void) => void;
  };
  localFetch: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
};

let modulePromise: Promise<ZonosEngineModule> | null = null;
let initPromise: Promise<void> | null = null;
let progressListenerRegistered = false;

function loadEngine(): Promise<ZonosEngineModule> {
  if (!modulePromise) {
    const engineUrl = "/zonos-engine/engine.js";
    modulePromise = import(/* @vite-ignore */ engineUrl) as Promise<ZonosEngineModule>;
    modulePromise.catch(() => { modulePromise = null; });
  }
  return modulePromise;
}

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      if (comma < 0) reject(new Error("The selected voice recording could not be read."));
      else resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("The selected voice recording could not be read."));
    reader.readAsDataURL(blob);
  });
}

function describeProgress(progress: EngineProgress): string {
  const loaded = progress.loaded / 1_000_000_000;
  const total = progress.total / 1_000_000_000;
  const label = progress.models.map((name) => {
    if (name === "backbone") return "voice model";
    if (name === "zac") return "audio decoder";
    if (name === "encoder") return "voice encoder";
    if (name === "teacher") return "voice reference model";
    return name;
  }).join(" + ");
  return `Loading ${label}: ${loaded.toFixed(2)} / ${total.toFixed(2)} GB`;
}

function explainZonosError(error: unknown, stage: string): string {
  const item = error instanceof Error ? error : new Error(String(error));
  const name = item.name || "Error";
  const message = item.message || "No error message was supplied by the browser.";
  const stack = item.stack
    ? item.stack.split("\n").slice(0, 4).join(" | ")
    : "";
  return [
    "Stage: " + stage,
    name + ": " + message,
    (item as Error & { cause?: unknown }).cause ? "Cause: " + String((item as Error & { cause?: unknown }).cause) : "",
    stack ? "Trace: " + stack : ""
  ].filter(Boolean).join(" — ").slice(0, 900);
}

export async function generateZonosSpeech(
  text: string,
  reference: File,
  onProgress: (message: string) => void
): Promise<Blob> {
  let stage = "checking WebGPU support";
  try {
    if (!("gpu" in navigator) || !(navigator as Navigator & { gpu?: unknown }).gpu) {
      throw new Error("This browser does not provide WebGPU, which ZONOS needs to run locally. VOXORA can use the F5-TTS or iPhone voice fallback instead.");
    }

    stage = "loading the ZONOS engine JavaScript";
    onProgress("Loading the ZONOS engine…");
    const engine = await loadEngine();

    if (!initPromise) {
      stage = "initializing WebGPU and downloading the ZONOS backbone and audio decoder";
      initPromise = engine.engine.init(
        (progress) => onProgress(describeProgress(progress)),
        { base: `${location.origin}/zonos-models/`, cache: true }
      ).catch((error) => {
        initPromise = null;
        throw error;
      });
    }

    stage = "initializing WebGPU and downloading the ZONOS backbone and audio decoder";
    onProgress("Starting ZONOS on this device. The first download can be large; keep VOXORA open.");
    await initPromise;

    if (!progressListenerRegistered) {
      engine.engine.onEncoderProgress((progress) => onProgress(describeProgress(progress)));
      progressListenerRegistered = true;
    }

    stage = "reading and preparing the selected voice sample";
    onProgress("Preparing your voice sample for ZONOS…");
    const speakerAudio = await toBase64(reference);

    stage = "generating speech through ZONOS localFetch";
    onProgress("ZONOS is generating the reply in your selected voice…");
    const response = await engine.localFetch("/v1/audio/speech", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "zonos3",
        input: text,
        response_format: "wav",
        language: "en_us",
        speaker_audio_base64: speakerAudio
      })
    });

    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`ZONOS could not generate speech (HTTP ${response.status}). ${detail.slice(0, 180)}`.trim());
    }

    stage = "reading the generated audio";
    const audio = await response.blob();
    if (!audio.size) throw new Error("ZONOS returned an empty audio file. Please try again.");
    onProgress("ZONOS finished. Playing your generated voice…");
    return audio.type ? audio : new Blob([audio], { type: "audio/wav" });
  } catch (error) {
    const diagnostic = new Error(explainZonosError(error, stage));
    (diagnostic as Error & { cause?: unknown }).cause = error;
    throw diagnostic;
  }
}
