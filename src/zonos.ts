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

async function waitForZonosInitialization(promise: Promise<void>): Promise<void> {
  let timer: number | undefined;
  try {
    await Promise.race([
      promise,
      new Promise<void>((_, reject) => {
        timer = window.setTimeout(() => {
          reject(new Error("ZONOS is taking too long to restore its models on this device. Keep VOXORA in the foreground and try again. Your saved voice profile is still saved on this device."));
        }, 120000);
      })
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

const ZONOS_SAMPLE_RATE = 44100;
const zonosSessionId = typeof crypto !== "undefined" && "randomUUID" in crypto
  ? crypto.randomUUID()
  : "voxora-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
let cachedSpeakerKey = "";
let cachedSpeakerId = "";
let cachedSpeakerPromiseKey = "";
let cachedSpeakerPromise: Promise<string> | null = null;
let warmedSpeechSpeakerKey = "";
let warmingSpeechSpeakerKey = "";
let warmingSpeechPromise: Promise<void> | null = null;

function bytesToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

async function prepareReferenceWav(file: File): Promise<{ base64: string; name: string }> {
  let decoded: AudioBuffer;
  try {
    const decoder = new OfflineAudioContext(1, 1, ZONOS_SAMPLE_RATE);
    decoded = await decoder.decodeAudioData(await file.arrayBuffer());
  } catch {
    throw new Error("ZONOS could not read this voice recording. Please use a WAV, MP3, or M4A audio file.");
  }

  const length = Math.max(1, Math.ceil(decoded.duration * ZONOS_SAMPLE_RATE));
  const renderer = new OfflineAudioContext(1, length, ZONOS_SAMPLE_RATE);
  const source = renderer.createBufferSource();
  source.buffer = decoded;
  source.connect(renderer.destination);
  source.start(0);
  const rendered = await renderer.startRendering();
  const mono = rendered.getChannelData(0);

  const buffer = new ArrayBuffer(44 + mono.length * 2);
  const view = new DataView(buffer);
  const write = (offset: number, value: string) => {
    for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i));
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + mono.length * 2, true);
  write(8, "WAVE");
  write(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, ZONOS_SAMPLE_RATE, true);
  view.setUint32(28, ZONOS_SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, mono.length * 2, true);
  for (let i = 0; i < mono.length; i++) {
    const sample = Math.max(-1, Math.min(1, mono[i]));
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
  }

  const baseName = file.name.replace(/\\.[^.]+$/, "") || "voice-reference";
  return { base64: bytesToBase64(buffer), name: baseName + ".wav" };
}

async function getOrCreateSpeaker(
  engine: ZonosEngineModule,
  reference: File,
  onProgress: (message: string) => void
): Promise<string> {
  const key = [reference.name, reference.size, reference.lastModified].join(":");
  if (key === cachedSpeakerKey && cachedSpeakerId) return cachedSpeakerId;
  // Share an in-flight speaker preparation between call warm-up and the first
  // generated reply, so the same sample is never encoded twice at once.
  if (cachedSpeakerPromise && cachedSpeakerPromiseKey === key) return cachedSpeakerPromise;

  const preparation = (async () => {
    onProgress("Preparing your voice sample for ZONOS…");
    const wav = await prepareReferenceWav(reference);
    onProgress("Creating your ZONOS voice profile…");
    const response = await engine.localFetch("/v2/speakers", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TTS-Session-ID": zonosSessionId
      },
      body: JSON.stringify({
        label: "VOXORA voice",
        speaker_audio_base64: wav.base64,
        speaker_audio_name: wav.name
      })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`ZONOS could not prepare your voice (HTTP ${response.status}). ${detail.slice(0, 180)}`.trim());
    }
    const speaker = await response.json() as { id?: unknown };
    if (typeof speaker.id !== "string" || !speaker.id) {
      throw new Error("ZONOS did not return a usable voice profile.");
    }
    cachedSpeakerKey = key;
    cachedSpeakerId = speaker.id;
    return speaker.id;
  })();

  cachedSpeakerPromiseKey = key;
  cachedSpeakerPromise = preparation;
  try {
    return await preparation;
  } catch (error) {
    if (cachedSpeakerPromise === preparation) {
      cachedSpeakerPromise = null;
      cachedSpeakerPromiseKey = "";
    }
    throw error;
  }
}

function describeProgress(progress: EngineProgress): string {
  const loaded = progress.loaded / 1_000_000_000;
  const total = progress.total / 1_000_000_000;
  const fetched = (progress.fetched || 0) / 1_000_000_000;
  const label = progress.models.map((name) => {
    if (name === "backbone") return "voice model";
    if (name === "zac") return "audio decoder";
    if (name === "encoder") return "voice encoder";
    if (name === "teacher") return "voice reference model";
    return name;
  }).join(" + ");
  if (fetched > 0.005) {
    return `Downloading ZONOS model files: ${loaded.toFixed(2)} / ${total.toFixed(2)} GB loaded (network: ${fetched.toFixed(2)} GB)`;
  }
  return `Restoring ZONOS from this device: ${loaded.toFixed(2)} / ${total.toFixed(2)} GB`;
}

async function inspectZonosCache(): Promise<{ entries: number; usage?: number; quota?: number }> {
  let entries = 0;
  try {
    if (typeof caches !== "undefined") {
      const cache = await caches.open("zonos3-web-models-v6");
      entries = (await cache.keys()).length;
    }
  } catch {
    // Cache Storage may be unavailable or restricted in private browsing.
  }
  let usage: number | undefined;
  let quota: number | undefined;
  try {
    const storage = navigator.storage;
    if (storage?.estimate) {
      const estimate = await storage.estimate();
      usage = estimate.usage;
      quota = estimate.quota;
    }
  } catch {
    // Storage estimates are optional and not supported in every Safari version.
  }
  return { entries, usage, quota };
}

function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000_000) return (bytes / 1_000_000_000).toFixed(2) + " GB";
  if (bytes >= 1_000_000) return (bytes / 1_000_000).toFixed(0) + " MB";
  return (bytes / 1_000).toFixed(0) + " KB";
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

async function readZonosJson(path: string): Promise<unknown> {
  const url = new URL("/zonos-models/" + path, location.origin).toString();
  let response: Response;
  try {
    response = await fetch(url, { cache: "no-store" });
  } catch (error) {
    const detail = error instanceof Error ? error.name + ": " + error.message : String(error);
    throw new Error("Could not fetch " + path + " (network or CORS failure). " + detail);
  }
  if (!response.ok) {
    throw new Error(path + " returned HTTP " + response.status + ". Final URL: " + response.url);
  }
  try {
    return await response.json() as unknown;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    throw new Error(path + " did not return valid JSON. " + detail);
  }
}

async function preflightZonosResources(): Promise<void> {
  const voices = await readZonosJson("voices/voices.json");
  if (!Array.isArray(voices) || voices.length === 0) {
    throw new Error("voices/voices.json did not contain the expected non-empty voice list.");
  }
  for (const model of ["backbone", "zac"]) {
    const manifest = await readZonosJson(model + "/manifest.json");
    if (!manifest || typeof manifest !== "object" ||
      (manifest as { format?: unknown }).format !== "zonos3-web-v1" ||
      !Array.isArray((manifest as { shards?: unknown }).shards)) {
      throw new Error(model + "/manifest.json is not a compatible ZONOS web model manifest.");
    }
  }
}

let currentProgressCallback: ((message: string) => void) | null = null;

function registerEncoderProgress(engine: ZonosEngineModule): void {
  if (progressListenerRegistered) return;
  engine.engine.onEncoderProgress((progress) => {
    currentProgressCallback?.(describeProgress(progress));
  });
  progressListenerRegistered = true;
}

/**
 * Starts ZONOS once and keeps its worker/WebGPU session alive for the lifetime
 * of this page. Calling this again reuses the same in-flight or ready promise.
 */
export async function warmZonosEngine(onProgress: (message: string) => void): Promise<void> {
  currentProgressCallback = onProgress;
  let stage = "checking WebGPU support";
  try {
    const engine = await loadEngine();

    if (initPromise) {
      onProgress("ZONOS is already running in this VOXORA session. Reusing the prepared models…");
      await waitForZonosInitialization(initPromise);
      registerEncoderProgress(engine);
      return;
    }

    const gpu = (navigator as Navigator & {
      gpu?: { requestAdapter: (options?: { powerPreference?: string }) => Promise<unknown> };
    }).gpu;
    if (!gpu) {
      throw new Error("This browser does not provide WebGPU, which ZONOS needs to run locally. VOXORA can use the F5-TTS or iPhone voice fallback instead.");
    }

    stage = "checking ZONOS model resources (voices and manifests)";
    onProgress("Checking access to the ZONOS voice list and model manifests…");
    await preflightZonosResources();

    stage = "checking the device WebGPU adapter";
    onProgress("Checking this device's WebGPU adapter…");
    let adapter: unknown;
    try {
      adapter = await gpu.requestAdapter({ powerPreference: "high-performance" });
    } catch (error) {
      const detail = error instanceof Error ? error.name + ": " + error.message : String(error);
      throw new Error("The browser could not start a WebGPU adapter. " + detail);
    }
    if (!adapter) throw new Error("The browser did not provide a usable WebGPU adapter.");

    stage = "checking saved ZONOS model files";
    const cacheBeforeInit = await inspectZonosCache();
    if (cacheBeforeInit.entries > 0) {
      onProgress("Found " + cacheBeforeInit.entries + " cached ZONOS model files. Restoring them from this device…");
    } else {
      onProgress("No saved ZONOS model files were found. The model may need to download again; keep VOXORA open.");
    }

    stage = "initializing WebGPU and loading the ZONOS models";
    onProgress(cacheBeforeInit.entries > 0
      ? "Restoring ZONOS from saved files on this device. Preparing in the background…"
      : "Starting ZONOS on this device. The first model download can be large; keep VOXORA open.");

    if (!initPromise) {
      initPromise = engine.engine.init(
        (progress) => currentProgressCallback?.(describeProgress(progress)),
        { base: `${location.origin}/zonos-models/`, cache: true }
      ).catch((error) => {
        initPromise = null;
        throw error;
      });
    }
    await waitForZonosInitialization(initPromise);

    const cacheAfterInit = await inspectZonosCache();
    if (cacheAfterInit.entries > 0) {
      const usageText = typeof cacheAfterInit.usage === "number"
        ? " Browser storage currently uses " + formatBytes(cacheAfterInit.usage) +
          (typeof cacheAfterInit.quota === "number" ? " of an estimated " + formatBytes(cacheAfterInit.quota) + "." : ".")
        : "";
      onProgress("ZONOS is ready and will stay loaded while VOXORA remains open. " + cacheAfterInit.entries + " model files are saved." + usageText);
    } else {
      onProgress("ZONOS is ready and will stay loaded while VOXORA remains open. Safari did not retain the model files in Cache Storage.");
    }
    registerEncoderProgress(engine);
  } catch (error) {
    throw new Error(explainZonosError(error, stage));
  }
}

/**
 * Prepares the local ZONOS engine and selected speaker while the call is
 * starting. The first reply can then reuse the same in-flight/ready profile.
 */
async function warmZonosSpeechPath(
  engine: ZonosEngineModule,
  speakerId: string,
  reference: File,
  onProgress: (message: string) => void
): Promise<void> {
  const key = [reference.name, reference.size, reference.lastModified].join(":");
  if (warmedSpeechSpeakerKey === key) return;
  if (warmingSpeechPromise && warmingSpeechSpeakerKey === key) return warmingSpeechPromise;

  const preparation = (async () => {
    onProgress("Priming ZONOS speech generation in the background…");
    const response = await engine.localFetch("/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TTS-Session-ID": zonosSessionId
      },
      body: JSON.stringify({
        model: "zonos3",
        input: "Ready.",
        response_format: "wav",
        language: "en_us",
        speaker_mode: "embedding",
        speaker_embedding_id: speakerId
      })
    });
    if (!response.ok) {
      const detail = await response.text().catch(() => "");
      throw new Error(`ZONOS speech warm-up failed (HTTP ${response.status}). ${detail.slice(0, 140)}`.trim());
    }
    const audio = await response.arrayBuffer();
    if (!audio.byteLength) throw new Error("ZONOS speech warm-up returned empty audio.");
    warmedSpeechSpeakerKey = key;
  })();

  warmingSpeechSpeakerKey = key;
  warmingSpeechPromise = preparation;
  try {
    await preparation;
  } finally {
    if (warmingSpeechPromise === preparation) {
      warmingSpeechPromise = null;
      warmingSpeechSpeakerKey = "";
    }
  }
}

/**
 * Loads the local model, prepares the selected speaker, and runs one short
 * discarded synthesis pass so the first real reply does not pay the full
 * speech-generation warm-up cost.
 */
export async function prepareZonosVoice(
  reference: File,
  onProgress: (message: string) => void
): Promise<void> {
  await warmZonosEngine(onProgress);
  const engine = await loadEngine();
  const speakerId = await getOrCreateSpeaker(engine, reference, onProgress);
  try {
    await warmZonosSpeechPath(engine, speakerId, reference, onProgress);
  } catch {
    // The saved voice remains usable even if optional speech-path priming fails.
    onProgress("Your ZONOS voice profile is prepared. Speech will warm up on the first reply.");
    return;
  }
  onProgress("ZONOS voice ready. Speech generation has also been warmed up for this session.");
}

export async function generateZonosSpeech(
  text: string,
  reference: File,
  onProgress: (message: string) => void
): Promise<Blob> {
  let stage = "preparing the ZONOS engine";
  try {
    currentProgressCallback = onProgress;
    await warmZonosEngine(onProgress);
    const engine = await loadEngine();

    stage = "creating or reusing the ZONOS speaker embedding";
    const speakerId = await getOrCreateSpeaker(engine, reference, onProgress);

    stage = "generating speech with the saved ZONOS speaker embedding";
    onProgress("ZONOS is generating the reply with your saved voice profile…");
    const response = await engine.localFetch("/v1/audio/speech", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-TTS-Session-ID": zonosSessionId
      },
      body: JSON.stringify({
        model: "zonos3",
        input: text,
        response_format: "wav",
        language: "en_us",
        speaker_mode: "embedding",
        speaker_embedding_id: speakerId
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
