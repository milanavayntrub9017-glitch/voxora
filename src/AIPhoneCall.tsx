import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Mic, Phone, PhoneOff, Send, ShieldCheck, Volume2, LoaderCircle, Headphones, Square, Copy, ExternalLink } from "lucide-react";
import "./ai-phone-call.css";
import { generateZonosSpeech, prepareZonosVoice } from "./zonos";
import VoiceNotes from "./VoiceNotes";
import { deleteVoiceProfile, listVoiceProfiles, loadVoiceProfile, saveVoiceProfile, type SavedVoiceProfile } from "./voiceProfiles";

type Message = { role: "user" | "assistant"; content: string; translatedContent?: string; translatedLanguage?: string };
type CallContext = {
  callerName?: string; yourName?: string; aboutYou?: string; workAndPublicInfo?: string; aboutCaller?: string;
  dynamics?: string; topic?: string; language?: string; opening?: string;
  briefing?: string; personalityStyle?: string; speakingStyle?: string; callerProfileId?: string; previousConversations?: string; updatedAt?: number;
};
type RecognitionResult = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type Recognition = {
  lang: string; interimResults: boolean;
  onresult: ((event: RecognitionResult) => void) | null;
  onerror: (() => void) | null; onend: (() => void) | null;
  start: () => void; stop: () => void;
};
type RecognitionWindow = Window & {
  SpeechRecognition?: new () => Recognition;
  webkitSpeechRecognition?: new () => Recognition;
};

const CONTEXT_KEY = "voxora-active-call-context";
const HISTORY_KEY = "voxora-ai-call-history";
const MAX_TURN_MS = 12000;
const SILENCE_END_MS = 900;

function getContext(): CallContext | null {
  try {
    const value = JSON.parse(localStorage.getItem(CONTEXT_KEY) || "null");
    return value && typeof value === "object" ? value as CallContext : null;
  } catch { return null; }
}

function getCallerHistoryContext(context: CallContext | null) {
  if (!context?.callerName) return "";
  try {
    const raw = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
    if (!Array.isArray(raw)) return "";
    const matches = raw.filter((item) => item && (context.callerProfileId
      ? item.callerProfileId === context.callerProfileId
      : String(item.caller || "").toLowerCase() === context.callerName?.toLowerCase()))
      .slice(0, 5);
    return matches.map((item) => {
      const messages = Array.isArray(item.messages) ? item.messages.slice(-8) : [];
      const transcript = messages.map((message: Message) => (message.role === "user" ? "User" : "VOXORA") + ": " + String(message.content || "").slice(0, 500)).join("\\n");
      return "Previous session (" + new Date(item.date).toLocaleDateString() + "):\\n" + transcript;
    }).join("\\n\\n").slice(0, 5000);
  } catch { return ""; }
}

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60).toString().padStart(2, "0");
  const remainder = (seconds % 60).toString().padStart(2, "0");
  return minutes + ":" + remainder;
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      if (comma < 0) reject(new Error("The microphone recording could not be read."));
      else resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("The microphone recording could not be read."));
    reader.readAsDataURL(blob);
  });
}

export default function AIPhoneCall() {
  const [profile, setProfile] = useState<File | null>(null);
  const [zonosReference, setZonosReference] = useState<File | null>(null);
  const [savedProfiles, setSavedProfiles] = useState<SavedVoiceProfile[]>([]);
  const [profileName, setProfileName] = useState("My Voice");
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [profileStorageBusy, setProfileStorageBusy] = useState(false);
  const [consent, setConsent] = useState(false);
  const [active, setActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [deviceVoiceActive, setDeviceVoiceActive] = useState(false);
  const [deviceVoiceText, setDeviceVoiceText] = useState("");
  const [zonosOpen, setZonosOpen] = useState(false);
  const [zonosDiagnostic, setZonosDiagnostic] = useState("");
  const [zonosPreparationStatus, setZonosPreparationStatus] = useState("Choose a saved voice to prepare ZONOS before your call.");
  const [autoListen, setAutoListen] = useState(true);
  const [translationEnabled, setTranslationEnabled] = useState(false);
  const [translationLanguage, setTranslationLanguage] = useState("English");
  const [translating, setTranslating] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [notice, setNotice] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [context, setContext] = useState<CallContext | null>(getContext);
  const recognitionRef = useRef<Recognition | null>(null);
  const activeRef = useRef(false);
  const autoListenRef = useRef(true);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const captureTimerRef = useRef<number | null>(null);
  const vadIntervalRef = useRef<number | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const playbackContextRef = useRef<AudioContext | null>(null);
  const playbackSourceRef = useRef<AudioBufferSourceNode | null>(null);
  const interruptingRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const messagesRef = useRef<Message[]>([]);
  const busyRef = useRef(false);

  useEffect(() => {
    void listVoiceProfiles().then(setSavedProfiles).catch(() => setNotice("Saved voice profiles are unavailable in this browser."));
  }, []);

  // Start local model and selected-speaker preparation as soon as a voice is
  // chosen, rather than waiting for the user to press Start Call.
  useEffect(() => {
    if (!zonosReference || active) {
      if (!zonosReference) setZonosPreparationStatus("Choose a saved voice to prepare ZONOS before your call.");
      return;
    }
    let current = true;
    setZonosPreparationStatus("Preparing ZONOS in the background… keep VOXORA open.");
    void prepareZonosVoice(zonosReference, (progress) => {
      if (current) setZonosPreparationStatus(progress);
    }).then(() => {
      if (current) setZonosPreparationStatus("ZONOS voice ready. Your first spoken reply can start sooner.");
    }).catch((error) => {
      if (!current) return;
      const detail = error instanceof Error ? error.message : "ZONOS could not prepare.";
      setZonosDiagnostic(detail);
      setZonosPreparationStatus("ZONOS could not prewarm. It will retry when you start a call.");
    });
    return () => { current = false; };
  }, [zonosReference, active]);

  useEffect(() => {
    const sync = () => setContext(getContext());
    window.addEventListener("voxora-call-context-updated", sync);
    return () => window.removeEventListener("voxora-call-context-updated", sync);
  }, []);

  useEffect(() => {
    if (!active) return;
    const timer = window.setInterval(() => setElapsed((value) => value + 1), 1000);
    return () => window.clearInterval(timer);
  }, [active]);

  useEffect(() => {
    autoListenRef.current = autoListen;
  }, [autoListen]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch { /* no active recognition */ }
      if (captureTimerRef.current !== null) window.clearTimeout(captureTimerRef.current);
      try { recorderRef.current?.stop(); } catch { /* recorder already stopped */ }
      streamRef.current?.getTracks().forEach((track) => track.stop());
      if (audioUrl) URL.revokeObjectURL(audioUrl);
      if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    };
  }, [audioUrl]);

  function stopMicrophone() {
    if (captureTimerRef.current !== null) {
      window.clearTimeout(captureTimerRef.current);
      captureTimerRef.current = null;
    }
    if (vadIntervalRef.current !== null) {
      window.clearInterval(vadIntervalRef.current);
      vadIntervalRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => undefined);
      audioContextRef.current = null;
    }
    try { recognitionRef.current?.stop(); } catch { /* no active recognition */ }
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") {
        recorderRef.current.onstop = null;
        recorderRef.current.stop();
      }
    } catch { /* recorder already stopped */ }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setListening(false);
  }

  async function handleSpokenInput(spoken: string) {
    const clean = spoken.trim();
    if (!clean || !activeRef.current) return;
    let translatedContent: string | undefined;
    if (translationEnabled) {
      setTranslating(true);
      setNotice("VOXORA is translating the captured speech…");
      try {
        const response = await fetch("/api/translate", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text: clean, targetLanguage: translationLanguage })
        });
        const data = await response.json() as { translatedText?: string; error?: string };
        if (!response.ok || !data.translatedText) throw new Error(data.error || "Translation is unavailable.");
        translatedContent = data.translatedText;
      } catch (error) {
        setNotice((error instanceof Error ? error.message : "Translation failed.") + " Continuing with the original speech.");
      } finally {
        setTranslating(false);
      }
    }
    await sendMessage(clean, translatedContent);
  }

  async function transcribeRecording(blob: Blob) {
    if (!blob.size || !activeRef.current) return;
    if (blob.size > 4 * 1024 * 1024) {
      setNotice("That recording was too large. Please try a shorter turn.");
      return;
    }
    try {
      setNotice("VOXORA is listening to your words…");
      const audio = await blobToBase64(blob);
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio, mimeType: blob.type || "audio/webm" })
      });
      const data = await response.json() as { text?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "Voice transcription is unavailable.");
      const spoken = (data.text || "").trim();
      if (spoken && activeRef.current) {
        await handleSpokenInput(spoken);
      } else if (activeRef.current && autoListenRef.current) {
        setNotice("I didn't catch that. Listening again…");
        window.setTimeout(() => startListening(), 700);
      } else {
        setNotice("No clear speech was detected. Tap Speak to try again.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Voice transcription failed. You can type instead.");
    }
  }

  async function startListening() {
    if (!activeRef.current || busyRef.current || listening || translating) return;
    if (audioRef.current && !audioRef.current.paused) {
      audioRef.current.pause();
      setSpeaking(false);
      setNotice("Voice response interrupted. Listening to you…");
    }
    const SpeechRecognition = (window as RecognitionWindow).SpeechRecognition ||
      (window as RecognitionWindow).webkitSpeechRecognition;
    if (SpeechRecognition) {
      try {
        const recognition = new SpeechRecognition();
        let receivedSpeech = false;
        let recognitionFailed = false;
        recognitionRef.current = recognition;
        recognition.lang = "en-NG";
        recognition.interimResults = false;
        recognition.onresult = (event) => {
          const spoken = event.results[0]?.[0]?.transcript?.trim() || "";
          receivedSpeech = Boolean(spoken);
          setListening(false);
          if (spoken) void handleSpokenInput(spoken);
        };
        recognition.onerror = () => {
          recognitionFailed = true;
          setListening(false);
          setNotice("Microphone input stopped. Check permission or use the recording option.");
        };
        recognition.onend = () => {
          setListening(false);
          // Some browsers end a recognition session without returning speech.
          // Re-arm only for a quiet/empty result, never after a permission error.
          if (!receivedSpeech && !recognitionFailed && activeRef.current && autoListenRef.current) {
            window.setTimeout(() => void startListening(), 450);
          }
        };
        setListening(true);
        setNotice("Listening. Speak naturally…");
        recognition.start();
        return;
      } catch { /* try MediaRecorder below */ }
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("This browser does not support microphone recording. You can type your message below.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!activeRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      const preferred = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = preferred ? new MediaRecorder(stream, { mimeType: preferred }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
      recorder.onerror = () => {
        setListening(false);
        setNotice("The microphone recording stopped unexpectedly. Please try again.");
      };
      recorder.onstop = () => {
        if (captureTimerRef.current !== null) {
          window.clearTimeout(captureTimerRef.current);
          captureTimerRef.current = null;
        }
        if (vadIntervalRef.current !== null) {
          window.clearInterval(vadIntervalRef.current);
          vadIntervalRef.current = null;
        }
        if (audioContextRef.current) {
          void audioContextRef.current.close().catch(() => undefined);
          audioContextRef.current = null;
        }
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        const recording = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        void transcribeRecording(recording);
      };
      recorder.start();
      setListening(true);
      setNotice("Listening. VOXORA will detect when you finish speaking…");
      captureTimerRef.current = window.setTimeout(() => {
        captureTimerRef.current = null;
        if (recorder.state !== "inactive") recorder.stop();
      }, MAX_TURN_MS);

      // End the recording shortly after the speaker naturally pauses.
      // If Web Audio is unavailable, the 12-second safety limit remains active.
      try {
        const AudioContextConstructor = window.AudioContext;
        if (AudioContextConstructor) {
          const audioContext = new AudioContextConstructor();
          audioContextRef.current = audioContext;
          const analyser = audioContext.createAnalyser();
          analyser.fftSize = 512;
          audioContext.createMediaStreamSource(stream).connect(analyser);
          const samples = new Uint8Array(analyser.fftSize);
          let speechDetected = false;
          let lastVoiceAt = Date.now();
          void audioContext.resume().catch(() => undefined);
          vadIntervalRef.current = window.setInterval(() => {
            if (recorder.state === "inactive") return;
            analyser.getByteTimeDomainData(samples);
            let energy = 0;
            for (let index = 0; index < samples.length; index++) {
              const amplitude = (samples[index] - 128) / 128;
              energy += amplitude * amplitude;
            }
            const level = Math.sqrt(energy / samples.length);
            if (level > 0.025) {
              speechDetected = true;
              lastVoiceAt = Date.now();
            } else if (speechDetected && Date.now() - lastVoiceAt >= SILENCE_END_MS) {
              recorder.stop();
            }
          }, 100);
        }
      } catch {
        // Keep the fixed maximum recording window as a compatibility fallback.
      }
    } catch {
      setListening(false);
      setNotice("Microphone access was blocked. Allow microphone access in Safari settings or type your message.");
    }
  }

  function playDeviceVoice(text: string) {
    if (!("speechSynthesis" in window) || !text.trim()) {
      setNotice("Your reply is still visible above, but this browser does not provide a built-in voice. You can continue by typing.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const voices = window.speechSynthesis.getVoices();
    const language = context?.language || "en";
    const matchingVoice = voices.find((voice) => voice.lang.toLowerCase() === language.toLowerCase()) ||
      voices.find((voice) => voice.lang.toLowerCase().startsWith(language.split("-")[0].toLowerCase())) ||
      voices.find((voice) => voice.lang.toLowerCase().startsWith("en"));
    if (matchingVoice) utterance.voice = matchingVoice;
    utterance.lang = matchingVoice?.lang || language;
    utterance.rate = 1;
    utterance.onstart = () => {
      setSpeaking(true);
      setDeviceVoiceActive(true);
      setNotice("VOXORA is speaking with your iPhone's built-in voice. This is not the cloned voice.");
    };
    utterance.onend = () => {
      setSpeaking(false);
      setDeviceVoiceActive(false);
      handleAudioEnded();
    };
    utterance.onerror = () => {
      setSpeaking(false);
      setDeviceVoiceActive(true);
      setNotice("Safari could not start the built-in voice. Tap Play device voice again, or continue by typing.");
    };
    setDeviceVoiceActive(true);
    setNotice("Tap Play device voice to hear VOXORA's reply.");
    window.speechSynthesis.speak(utterance);
  }

  async function copyReplyForZonos() {
    if (!deviceVoiceText.trim()) return;
    try {
      await navigator.clipboard.writeText(deviceVoiceText);
      setNotice("VOXORA's reply copied. Open ZONOS and paste it into the text box.");
    } catch {
      setNotice("Copy is unavailable in this browser. Select and copy VOXORA's reply from the transcript, then open ZONOS.");
    }
  }

  function openZonosStudio() {
    setZonosOpen(true);
    setNotice("ZONOS is opening inside VOXORA. Copy the reply, then paste it into the embedded studio and select your permitted voice sample.");
  }

  async function saveCurrentVoiceProfile() {
    if (!zonosReference || !profileName.trim() || active || busy || profileStorageBusy) return;
    setProfileStorageBusy(true);
    try {
      const id = selectedProfileId || "voice-" + Date.now();
      await saveVoiceProfile(id, profileName.trim(), zonosReference);
      setSavedProfiles(await listVoiceProfiles());
      setSelectedProfileId(id);
      setNotice("Voice profile saved privately on this device.");
    } catch {
      setNotice("Could not save this voice sample. Check available device storage and try again.");
    } finally {
      setProfileStorageBusy(false);
    }
  }

  async function chooseSavedVoiceProfile(id: string) {
    if (!id || active || busy) return;
    setProfileStorageBusy(true);
    try {
      const file = await loadVoiceProfile(id);
      if (!file) throw new Error("That saved voice profile could not be found.");
      setZonosReference(file);
      setSelectedProfileId(id);
      setProfileName(savedProfiles.find((item) => item.id === id)?.name || "My Voice");
      setNotice("Saved voice profile selected.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not open saved voice profile.");
    } finally {
      setProfileStorageBusy(false);
    }
  }

  async function removeSavedVoiceProfile() {
    if (!selectedProfileId || active || busy || profileStorageBusy) return;
    setProfileStorageBusy(true);
    try {
      await deleteVoiceProfile(selectedProfileId);
      setSavedProfiles(await listVoiceProfiles());
      setSelectedProfileId("");
      setZonosReference(null);
      setProfileName("My Voice");
      setNotice("Saved voice profile deleted from this device.");
    } catch {
      setNotice("Could not delete this saved voice profile.");
    } finally {
      setProfileStorageBusy(false);
    }
  }

  async function sendMessage(raw = message, translatedContent?: string) {
    const clean = raw.trim().slice(0, 2000);
    if (!clean || !activeRef.current || (!profile && !zonosReference) || !consent || busyRef.current) return;
    stopMicrophone();
    const next = [...messagesRef.current, { role: "user" as const, content: clean, ...(translatedContent ? { translatedContent, translatedLanguage: translationLanguage } : {}) }].slice(-12);
    messagesRef.current = next;
    setMessages(next);
    setMessage("");
    busyRef.current = true;
    setBusy(true);
    setNotice("VOXORA is thinking…");
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: next,
          personality: "friendly",
          callContext: { ...context, previousConversations: getCallerHistoryContext(context) },
          responseMode: "voice-call"
        })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "VOXORA could not prepare a reply.");

      const updated = [...next, { role: "assistant" as const, content: data.reply }].slice(-12);
      messagesRef.current = updated;
      setMessages(updated);

      let generatedAudio: Blob | null = null;
      let zonosFailure = "";
      setZonosDiagnostic("");
      if (zonosReference) {
        try {
          generatedAudio = await generateZonosSpeech(data.reply, zonosReference, setNotice);
        } catch (error) {
          zonosFailure = error instanceof Error ? error.message : "ZONOS could not generate speech.";
          setZonosDiagnostic(zonosFailure);
          if (profile) setNotice(zonosFailure + " Trying the F5-TTS fallback…");
        }
      }

      if (!generatedAudio && profile) {
        const speech = new FormData();
        speech.append("profile", profile, profile.name);
        speech.append("text", data.reply);
        speech.append("speed", "1");
        setNotice(zonosFailure ? "ZONOS was unavailable. Trying your F5-TTS voice profile…" : "VOXORA is preparing your F5-TTS voice response…");
        const speechResponse = await fetch("/api/generate-speech", { method: "POST", body: speech });
        if (speechResponse.ok) {
          generatedAudio = await speechResponse.blob();
          if (!generatedAudio.size) throw new Error("The F5-TTS voice response was empty. Your text reply is saved above.");
        } else {
          const errorData = await speechResponse.json().catch(() => ({})) as { error?: string };
          const detail = errorData.error || "F5-TTS voice generation is temporarily unavailable.";
          if (!zonosFailure) zonosFailure = detail;
          else zonosFailure += " F5-TTS fallback: " + detail;
          setNotice(zonosFailure + " Your text reply is saved above.");
        }
      }

      if (generatedAudio) {
        setDeviceVoiceText("");
        setDeviceVoiceActive(false);
        try {
          const playbackContext = playbackContextRef.current;
          if (!playbackContext) throw new Error("Audio playback is not unlocked yet.");
          if (playbackContext.state !== "running") await playbackContext.resume();
          const audioData = await generatedAudio.arrayBuffer();
          const decodedAudio = await playbackContext.decodeAudioData(audioData);
          const source = playbackContext.createBufferSource();
          source.buffer = decodedAudio;
          source.connect(playbackContext.destination);
          playbackSourceRef.current = source;
          source.onended = () => {
            if (playbackSourceRef.current === source) playbackSourceRef.current = null;
            if (interruptingRef.current) {
              interruptingRef.current = false;
              return;
            }
            handleAudioEnded();
          };
          source.start();
          setSpeaking(true);
          setNotice(zonosReference && !zonosFailure
            ? "VOXORA is speaking with your ZONOS voice. You can interrupt at any time."
            : "VOXORA is speaking with your available voice engine. You can interrupt at any time.");
        } catch {
          const url = URL.createObjectURL(generatedAudio);
          setAudioUrl(url);
          setSpeaking(false);
          setNotice("Your reply is ready. If Safari blocks automatic playback, tap Play below.");
        }
      } else if ("speechSynthesis" in window) {
        setDeviceVoiceText(data.reply);
        setDeviceVoiceActive(true);
        setNotice((zonosFailure ? zonosFailure + " " : "") + "Using your iPhone's built-in voice as a temporary fallback. This is not the cloned voice.");
        playDeviceVoice(data.reply);
      } else {
        setNotice((zonosFailure ? zonosFailure + " " : "") + "Your text reply is saved above. Voice generation is unavailable right now.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The call response could not be completed.");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function handleAudioEnded() {
    setSpeaking(false);
    if (activeRef.current && autoListenRef.current) {
      setNotice("VOXORA finished speaking. Listening for your reply…");
      window.setTimeout(() => startListening(), 350);
    } else if (activeRef.current) {
      setNotice("VOXORA has finished. Tap Speak when you're ready.");
    }
  }

  function startCall() {
    if ((!profile && !zonosReference) || !consent) {
      setNotice("Choose a ZONOS audio sample or an F5-TTS profile, and confirm you have permission to use that voice.");
      return;
    }
    try {
      const AudioContextConstructor = window.AudioContext;
      if (AudioContextConstructor) {
        const playbackContext = playbackContextRef.current || new AudioContextConstructor();
        playbackContextRef.current = playbackContext;
        void playbackContext.resume().catch(() => undefined);
      }
    } catch {
      // Keep the native audio controls available if Web Audio is unavailable.
    }
    activeRef.current = true;
    setActive(true);
    setElapsed(0);
    messagesRef.current = [];
    setMessages([]);
    setNotice(zonosReference
      ? "Session started. Preparing ZONOS in the background so it is ready when VOXORA speaks…"
      : "Session started. Tap Speak or type your first message.");

    // Prepare both the page-level ZONOS engine and this selected speaker
    // during call startup. The first generated reply reuses this cached profile
    // instead of waiting for another voice-encoding step after the AI responds.
    if (zonosReference) {
      void prepareZonosVoice(zonosReference, setNotice).catch((error) => {
        const detail = error instanceof Error ? error.message : "ZONOS could not prepare.";
        setZonosDiagnostic(detail);
        setNotice("ZONOS could not prepare in the background. VOXORA will retry when it generates a voice reply.");
      });
    }

    // Start microphone capture directly from the user's Start Call gesture.
    // This removes the extra Speak tap at the beginning of a hands-free session.
    if (autoListenRef.current) {
      void startListening();
    } else {
      setNotice("Session started. Tap Speak whenever you're ready.");
    }
  }

  function endCall() {
    activeRef.current = false;
    setActive(false);
    stopMicrophone();
    if (audioRef.current) audioRef.current.pause();
    try { playbackSourceRef.current?.stop(); } catch { /* source already ended */ }
    playbackSourceRef.current = null;
    if (playbackContextRef.current) {
      void playbackContextRef.current.close().catch(() => undefined);
      playbackContextRef.current = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
    setDeviceVoiceActive(false);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    const finalMessages = messagesRef.current;
    if (finalMessages.length) {
      try {
        const previous = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
        const history = Array.isArray(previous) ? previous : [];
        history.unshift({
          id: "call-" + Date.now(),
          caller: context?.callerName || "VOXORA",
          callerProfileId: context?.callerProfileId || "",
          date: new Date().toISOString(),
          durationSeconds: elapsed,
          translationEnabled,
          translationLanguage: translationEnabled ? translationLanguage : "",
          transcript: finalMessages.map((item) => (item.role === "user" ? "YOU: " : "VOXORA: ") + item.content + (item.translatedContent ? "\nTRANSLATION (" + (item.translatedLanguage || translationLanguage) + "): " + item.translatedContent : "")).join("\n\n"),
          messages: finalMessages
        });
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 10)));
      } catch { /* local history is optional */ }
    }
    setNotice(finalMessages.length ? "Session ended. This conversation was saved on this device." : "Session ended.");
  }

  function interruptAndListen() {
    if (audioRef.current) audioRef.current.pause();
    const activeSource = playbackSourceRef.current;
    if (activeSource) interruptingRef.current = true;
    try { activeSource?.stop(); } catch { /* source already ended */ }
    playbackSourceRef.current = null;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(false);
    setDeviceVoiceActive(false);
    setNotice("You interrupted VOXORA. Your turn…");
    window.setTimeout(() => startListening(), 150);
  }

  return (
    <section className="ai-call-section section-wrap" id="ai-call">
      <div className="ai-call-heading">
        <span className="eyebrow">VOXORA · AI VOICE SESSION</span>
        <h2>Your AI call.<br /><span>Your chosen voice.</span></h2>
        <p>Start once, speak naturally, and VOXORA will listen, answer in your chosen voice, then listen again automatically.</p>
      </div>
      <div className="ai-call-panel">
        <div className="ai-call-topline">
          <span><i className={active ? "ai-call-dot active" : "ai-call-dot"} /> {active ? "SESSION IN PROGRESS" : "READY TO CONNECT"}</span>
          <small>{active ? formatDuration(elapsed) : context?.callerName ? "CALLER · " + context.callerName : "NEW VOICE SESSION"}</small>
        </div>
        <div className={listening ? "ai-call-orb listening" : busy || speaking ? "ai-call-orb thinking" : "ai-call-orb"}>
          {busy ? <LoaderCircle size={34} className="ai-call-spin" /> : speaking ? <Volume2 size={36} /> : <AudioWaveform size={36} />}
        </div>
        <div className="ai-call-status">{listening ? "Listening to you…" : busy ? "VOXORA is preparing a reply…" : speaking ? "VOXORA is speaking…" : active ? "You're connected to VOXORA" : "Your next conversation starts here"}</div>
        {context && <div className="ai-call-context">
          <strong>{context.callerName || "Saved caller"} · {context.dynamics || "Conversation"}</strong>
          <span>{context.topic || "Using your saved caller context"}</span>
          {context.briefing && <small>Conversation briefing connected</small>}
        </div>}
        <div className="ai-call-profile">
          <label>Saved voice profiles
            <select value={selectedProfileId} disabled={active || busy || profileStorageBusy || savedProfiles.length === 0}
              onChange={(event) => void chooseSavedVoiceProfile(event.target.value)}>
              <option value="">{savedProfiles.length ? "Choose a saved voice profile" : "No saved profiles yet"}</option>
              {savedProfiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <label>ZONOS voice sample (audio file)
            <input type="file" accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg" disabled={active || busy || profileStorageBusy}
              onChange={(event) => { setZonosReference(event.target.files?.[0] || null); setSelectedProfileId(""); }} />
          </label>
          <div className="ai-call-file-name">{zonosReference ? zonosReference.name : "Choose a clear 5–15 second recording of the permitted speaker"}</div>
          {zonosReference && <div className="ai-call-zonos-readiness" role="status">
            <span className={zonosPreparationStatus.startsWith("ZONOS voice ready") ? "ready" : "preparing"} />
            <small>{zonosPreparationStatus}</small>
          </div>}
          <div className="ai-call-save-profile">
            <label>Profile name
              <input value={profileName} maxLength={48} disabled={active || busy || profileStorageBusy}
                onChange={(event) => setProfileName(event.target.value)} placeholder="e.g. My Voice" />
            </label>
            <button type="button" onClick={() => void saveCurrentVoiceProfile()}
              disabled={!zonosReference || !profileName.trim() || active || busy || profileStorageBusy}>
              {profileStorageBusy ? "Working…" : selectedProfileId ? "Update saved profile" : "Save voice profile"}
            </button>
            {selectedProfileId && <button type="button" className="ai-call-remove-profile" onClick={() => void removeSavedVoiceProfile()}
              disabled={active || busy || profileStorageBusy}>Delete saved profile</button>}
          </div>
          <label className="ai-call-f5-fallback">F5-TTS fallback voice profile (.zip, optional)
            <input type="file" accept=".zip,application/zip,application/x-zip-compressed" disabled={active || busy}
              onChange={(event) => setProfile(event.target.files?.[0] || null)} />
          </label>
          <div className="ai-call-file-name">{profile ? profile.name : "Optional: keep your existing F5-TTS ZIP as a backup"}</div>
          <label className="ai-call-consent">
            <input type="checkbox" checked={consent} disabled={active || busy} onChange={(event) => setConsent(event.target.checked)} />
            <span>I am the speaker or have explicit permission to use this voice profile for AI-generated speech.</span>
          </label>
          <p><ShieldCheck size={15} /> ZONOS processes the selected audio sample locally in this browser after downloading its model files. If you add the optional F5-TTS ZIP, it is sent to the connected F5-TTS Space only when that fallback is needed.</p>
        </div>
        <div className="ai-call-transcript-heading"><strong>CALL TRANSCRIPT</strong><span>{messages.length} messages · saved on this device when the session ends</span></div>
        <div className="ai-call-transcript" aria-live="polite">
          {messages.length ? messages.map((item, index) => (
            <div className={item.role === "user" ? "ai-call-message user" : "ai-call-message"} key={index}>
              <strong>{item.role === "user" ? "YOU" : "VOXORA"}</strong><p>{item.content}</p>
              {item.translatedContent && <div className="ai-call-translation-result"><span>TRANSLATED · {(item.translatedLanguage || translationLanguage).toUpperCase()}</span><p>{item.translatedContent}</p></div>}
            </div>
          )) : <div className="ai-call-empty">Your conversation will appear here after you begin.</div>}
        </div>
        {audioUrl && <div className="ai-call-audio">
          <Volume2 size={17} /><span>VOXORA generated voice response</span>
          <audio ref={audioRef} controls src={audioUrl} onEnded={handleAudioEnded}>Audio playback is not supported by this browser.</audio>
        </div>}
        {deviceVoiceText && <div className="ai-call-audio ai-call-device-voice">
          <Headphones size={17} /><span>Device voice fallback · not the cloned voice</span>
          <button type="button" onClick={() => playDeviceVoice(deviceVoiceText)} disabled={speaking}>Play device voice</button>
          {speaking && <button type="button" onClick={() => { window.speechSynthesis.cancel(); setSpeaking(false); setDeviceVoiceActive(false); }}>Stop voice</button>}
          <div className="ai-call-zonos-note">
            <strong>Try ZONOS voice cloning</strong>
            <small>Automatic local ZONOS generation failed. The exact error is shown below so we can diagnose it.</small>
            {zonosDiagnostic && <div className="ai-call-zonos-diagnostic"><strong>ZONOS error</strong><small>{zonosDiagnostic}</small></div>}
            <button type="button" onClick={() => void copyReplyForZonos()}><Copy size={14} /> Copy reply for ZONOS</button>
            <button type="button" onClick={openZonosStudio}><ExternalLink size={14} /> {zonosOpen ? "ZONOS studio is open below" : "Open ZONOS inside VOXORA"}</button>
            {zonosOpen && <div className="ai-call-zonos-embed">
              <div className="ai-call-zonos-embed-head">
                <span>ZONOS3-Mini · Browser voice studio</span>
                <button type="button" onClick={() => setZonosOpen(false)}>Close studio</button>
              </div>
              <iframe
                title="ZONOS3-Mini browser voice cloning studio"
                src="https://zyphra.com/zonos3-mini/localplayground/lite?api=web"
                allow="microphone; autoplay; clipboard-read; clipboard-write"
                referrerPolicy="strict-origin-when-cross-origin"
                loading="lazy"
              />
              <small>The studio runs on Zyphra's website inside this panel. Paste your copied reply and generate speech there. VOXORA cannot yet retrieve the generated WAV automatically from this embedded page. If the panel is blocked by the browser, <a href="https://zyphra.com/zonos3-mini/localplayground/lite?api=web" target="_blank" rel="noreferrer">open ZONOS in a new tab</a>.</small>
            </div>}
          </div>
        </div>}
        {active && <div className="ai-call-translation-tools">
          <label className="ai-call-translation-toggle"><input type="checkbox" checked={translationEnabled} onChange={(event) => setTranslationEnabled(event.target.checked)} disabled={busy || translating} /> Translate captured speech</label>
          <label className="ai-call-translation-language">Translate into
            <select value={translationLanguage} onChange={(event) => setTranslationLanguage(event.target.value)} disabled={!translationEnabled || busy || translating}>
              <option>English</option><option>Nigerian Pidgin</option><option>Igbo</option><option>Yoruba</option><option>Hausa</option><option>French</option><option>Spanish</option><option>Portuguese</option><option>Arabic</option><option>German</option><option>Chinese</option>
            </select>
          </label>
          {translating && <small>Translating this speech segment…</small>}
        </div>}
        {active && <div className="ai-call-options">
          <label><input type="checkbox" checked={autoListen} onChange={(event) => setAutoListen(event.target.checked)} /> Automatically listen after VOXORA speaks</label>
        </div>}
        {active && <form className="ai-call-compose" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Type a message…" maxLength={2000} disabled={busy} />
          <button type="submit" disabled={busy || !message.trim()} aria-label="Send message"><Send size={18} /></button>
        </form>}
        <div className="ai-call-controls">
          {!active ? <button type="button" className="ai-call-start" onClick={startCall} disabled={(!profile && !zonosReference) || !consent}>
            <Phone size={17} /> Start AI call session
          </button> : <>
            <button type="button" className="ai-call-mic" onClick={startListening} disabled={busy || listening || translating || speaking}>
              <Mic size={17} /> {listening ? "Listening…" : "Speak"}
            </button>
            {speaking && <button type="button" className="ai-call-interrupt" onClick={interruptAndListen}>
              <Square size={15} /> Interrupt
            </button>}
            <button type="button" className="ai-call-end" onClick={endCall} disabled={busy || translating}>
              <PhoneOff size={17} /> End session
            </button>
          </>}
        </div>
        {notice && <p className="ai-call-notice" role="status">{notice}</p>}
        <small className="ai-call-disclaimer">VOXORA currently uses automatic turn-taking: it listens, detects when you finish, prepares a reply, speaks, and listens again. It is not yet a full-duplex live audio or phone-network call. ZONOS runs locally in a WebGPU-capable browser; its first model download is large and later sessions can reuse the browser cache. F5-TTS and your iPhone's built-in voice remain fallbacks.</small>
      </div>
      <VoiceNotes />
    </section>
  );
}
