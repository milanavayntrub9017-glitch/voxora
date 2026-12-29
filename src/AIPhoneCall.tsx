import { useEffect, useRef, useState } from "react";
import { AudioWaveform, Mic, MicOff, Phone, PhoneOff, Send, ShieldCheck, Volume2, LoaderCircle } from "lucide-react";
import "./ai-phone-call.css";

type Message = { role: "user" | "assistant"; content: string };
type CallContext = {
  callerName?: string; yourName?: string; aboutYou?: string; aboutCaller?: string;
  dynamics?: string; topic?: string; language?: string; opening?: string;
  briefing?: string; updatedAt?: number;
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

function getContext(): CallContext | null {
  try {
    const value = JSON.parse(localStorage.getItem(CONTEXT_KEY) || "null");
    return value && typeof value === "object" ? value as CallContext : null;
  } catch { return null; }
}

export default function AIPhoneCall() {
  const [profile, setProfile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [active, setActive] = useState(false);
  const [listening, setListening] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [notice, setNotice] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [context, setContext] = useState<CallContext | null>(getContext);
  const recognitionRef = useRef<Recognition | null>(null);
  const activeRef = useRef(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const sync = () => setContext(getContext());
    window.addEventListener("voxora-call-context-updated", sync);
    return () => window.removeEventListener("voxora-call-context-updated", sync);
  }, []);

  useEffect(() => {
    return () => {
      try { recognitionRef.current?.stop(); } catch { /* no active microphone */ }
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  function startListening() {
    if (!activeRef.current || busy) return;
    const SpeechRecognition = (window as RecognitionWindow).SpeechRecognition ||
      (window as RecognitionWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice("Voice input is not available in this browser. You can type your message below.");
      return;
    }
    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognition.lang = "en-NG";
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const spoken = event.results[0]?.[0]?.transcript?.trim() || "";
        setListening(false);
        if (spoken) void sendMessage(spoken);
      };
      recognition.onerror = () => {
        setListening(false);
        setNotice("Microphone input stopped. Check browser microphone permission or type your message.");
      };
      recognition.onend = () => setListening(false);
      setListening(true);
      setNotice("Listening. Speak naturally, then VOXORA will respond.");
      recognition.start();
    } catch {
      setListening(false);
      setNotice("The microphone could not start. Check permission and try again.");
    }
  }

  async function sendMessage(raw = message) {
    const clean = raw.trim().slice(0, 2000);
    if (!clean || !activeRef.current || !profile || !consent || busy) return;
    try { recognitionRef.current?.stop(); } catch { /* no active microphone */ }
    setListening(false);
    const next = [...messages, { role: "user" as const, content: clean }].slice(-12);
    setMessages(next);
    setMessage("");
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
          callContext: context,
          responseMode: "voice-call"
        })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "VOXORA could not prepare a reply.");

      const speech = new FormData();
      speech.append("profile", profile, profile.name);
      speech.append("text", data.reply);
      speech.append("speed", "1");
      setNotice("VOXORA is preparing your voice response…");
      const speechResponse = await fetch("/api/generate-speech", { method: "POST", body: speech });
      if (!speechResponse.ok) {
        const errorData = await speechResponse.json().catch(() => ({})) as { error?: string };
        throw new Error(errorData.error || "The text reply is ready, but voice generation failed.");
      }
      const blob = await speechResponse.blob();
      if (!blob.size) throw new Error("The generated voice response was empty. Please try again.");
      const url = URL.createObjectURL(blob);
      setAudioUrl(url);
      setMessages([...next, { role: "assistant" as const, content: data.reply }].slice(-12));
      setNotice("VOXORA has replied. Listen, then tap the microphone to continue.");
      window.setTimeout(() => {
        const player = audioRef.current;
        if (player) void player.play().catch(() => setNotice("Your reply is ready. Tap Play to hear it."));
      }, 100);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "The call response could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  function startCall() {
    if (!profile || !consent) {
      setNotice("Choose your voice profile and confirm you have permission to use it first.");
      return;
    }
    activeRef.current = true;
    setActive(true);
    setMessages([]);
    setNotice("Session started. Tap the microphone or type your first message.");
  }

  function endCall() {
    activeRef.current = false;
    setActive(false);
    try { recognitionRef.current?.stop(); } catch { /* no active microphone */ }
    setListening(false);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    if (messages.length) {
      try {
        const previous = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
        const history = Array.isArray(previous) ? previous : [];
        history.unshift({
          id: "call-" + Date.now(),
          caller: context?.callerName || "VOXORA",
          date: new Date().toISOString(),
          messages
        });
        localStorage.setItem(HISTORY_KEY, JSON.stringify(history.slice(0, 10)));
      } catch { /* call history is optional if local storage is unavailable */ }
    }
    setNotice(messages.length ? "Session ended. This conversation was saved on this device." : "Session ended.");
  }

  return (
    <section className="ai-call-section section-wrap" id="ai-call">
      <div className="ai-call-heading">
        <span className="eyebrow">VOXORA · CALL EXPERIENCE · FIRST BUILD</span>
        <h2>Your AI call.<br /><span>Your chosen voice.</span></h2>
        <p>Start a voice conversation with VOXORA. Speak or type, and hear its replies in the voice profile you are authorised to use.</p>
      </div>
      <div className="ai-call-panel">
        <div className="ai-call-topline">
          <span><i className={active ? "ai-call-dot active" : "ai-call-dot"} /> {active ? "SESSION IN PROGRESS" : "READY TO CONNECT"}</span>
          <small>{context?.callerName ? "CALLER · " + context.callerName : "NEW VOICE SESSION"}</small>
        </div>
        <div className={listening ? "ai-call-orb listening" : busy ? "ai-call-orb thinking" : "ai-call-orb"}>
          {busy ? <LoaderCircle size={34} className="ai-call-spin" /> : <AudioWaveform size={36} />}
        </div>
        <div className="ai-call-status">{listening ? "Listening to you…" : busy ? "VOXORA is preparing a reply…" : active ? "You're connected to VOXORA" : "Your next conversation starts here"}</div>
        {context && <div className="ai-call-context">
          <strong>{context.callerName || "Saved caller"} · {context.dynamics || "Conversation"}</strong>
          <span>{context.topic || "Using your saved caller context"}</span>
          {context.briefing && <small>Conversation briefing connected</small>}
        </div>}
        <div className="ai-call-profile">
          <label>F5-TTS voice profile (.zip)
            <input type="file" accept=".zip,application/zip,application/x-zip-compressed" disabled={active || busy}
              onChange={(event) => setProfile(event.target.files?.[0] || null)} />
          </label>
          <div className="ai-call-file-name">{profile ? profile.name : "Choose your saved voice profile ZIP"}</div>
          <label className="ai-call-consent">
            <input type="checkbox" checked={consent} disabled={active || busy} onChange={(event) => setConsent(event.target.checked)} />
            <span>I am the speaker or have explicit permission to use this voice profile for AI-generated speech.</span>
          </label>
          <p><ShieldCheck size={15} /> Your voice ZIP is sent to the connected F5-TTS Space only when a reply is generated. It is not saved to VOXORA's database.</p>
        </div>
        <div className="ai-call-transcript" aria-live="polite">
          {messages.length ? messages.map((item, index) => (
            <div className={item.role === "user" ? "ai-call-message user" : "ai-call-message"} key={index}>
              <strong>{item.role === "user" ? "YOU" : "VOXORA"}</strong><p>{item.content}</p>
            </div>
          )) : <div className="ai-call-empty">Your conversation will appear here after you begin.</div>}
        </div>
        {audioUrl && <div className="ai-call-audio">
          <Volume2 size={17} /><span>VOXORA voice response</span>
          <audio ref={audioRef} controls src={audioUrl}>Audio playback is not supported by this browser.</audio>
        </div>}
        {active && <form className="ai-call-compose" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <input value={message} onChange={(event) => setMessage(event.target.value)} placeholder="Type a message…" maxLength={2000} disabled={busy} />
          <button type="button" onClick={startListening} disabled={busy || listening} aria-label="Speak to VOXORA"><Mic size={18} /></button>
          <button type="submit" disabled={busy || !message.trim()} aria-label="Send message"><Send size={18} /></button>
        </form>}
        <div className="ai-call-controls">
          {!active ? <button type="button" className="ai-call-start" onClick={startCall} disabled={!profile || !consent}>
            <Phone size={17} /> Start AI call session
          </button> : <>
            <button type="button" className="ai-call-mic" onClick={startListening} disabled={busy || listening}>
              <Mic size={17} /> {listening ? "Listening…" : "Speak"}
            </button>
            <button type="button" className="ai-call-end" onClick={endCall} disabled={busy}>
              <PhoneOff size={17} /> End session
            </button>
          </>}
        </div>
        {notice && <p className="ai-call-notice" role="status">{notice}</p>}
        <small className="ai-call-disclaimer">This first build is a voice-based AI session, not a call over the mobile phone network. It uses browser microphone access and turn-by-turn F5-TTS speech generation. Browser support and free Hugging Face Space availability may vary.</small>
      </div>
    </section>
  );
}
