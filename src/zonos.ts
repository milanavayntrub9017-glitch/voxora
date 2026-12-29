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

export async function generateZonosSpeech(
  text: string,
  reference: File,
  onProgress: (message: string) => void
): Promise<Blob> {
  if (!("gpu" in navigator) || !(navigator as Navigator & { gpu?: unknown }).gpu) {
    throw new Error("This browser does not provide WebGPU, which ZONOS needs to run locally. VOXORA can use the F5-TTS or iPhone voice fallback instead.");
  }

  const engine = await loadEngine();
  if (!initPromise) {
    initPromise = engine.engine.init(
      (progress) => onProgress(describeProgress(progress)),
      { base: `${location.origin}/zonos-models/`, cache: true }
    ).catch((error) => {
      initPromise = null;
      throw error;
    });
  }

  onProgress("Starting ZONOS on this device. The first download can be large; keep VOXORA open.");
  await initPromise;

  if (!progressListenerRegistered) {
    engine.engine.onEncoderProgress((progress) => onProgress(describeProgress(progress)));
    progressListenerRegistered = true;
  }
  onProgress("Preparing your voice sample for ZONOS…");
  const speakerAudio = await toBase64(reference);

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

  const audio = await response.blob();
  if (!audio.size) throw new Error("ZONOS returned an empty audio file. Please try again.");
  onProgress("ZONOS finished. Playing your generated voice…");
  return audio.type ? audio : new Blob([audio], { type: "audio/wav" });
}
