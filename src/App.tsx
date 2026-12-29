import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import CallWorkspace from "./CallWorkspace";
import AIPhoneCall from "./AIPhoneCall";
import LiveCoach from "./LiveCoach";
import VoiceStudio from "./VoiceStudio";
import ClonedVoiceChat from "./ClonedVoiceChat";
import {
  ArrowDown, ArrowRight, AudioLines, AudioWaveform, Check, Copy,
  Headphones, LockKeyhole, Menu, Mic, RefreshCw, ShieldCheck, Sparkles,
  Volume2, X, Zap
} from "lucide-react";

const features = [
  {
    icon: AudioWaveform,
    title: "Natural voice conversations",
    text: "Talk naturally instead of typing every thought. VOXORA is being designed around fluid, low-friction voice interaction."
  },
  {
    icon: LockKeyhole,
    title: "Privacy as a priority",
    text: "A privacy-first foundation, with clear controls and no unnecessary collection of personal information."
  },
  {
    icon: Zap,
    title: "Simple by design",
    text: "A focused experience that gets out of your way and keeps the conversation at the centre."
  }
];



type SpeechResultEvent = { results: ArrayLike<ArrayLike<{ transcript: string }>> };
type SpeechRecognitionLike = {
  lang: string;
  interimResults: boolean;
  onresult: ((event: SpeechResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
};

type ActiveCallContext = {
  callerName: string;
  yourName: string;
  aboutYou: string;
  aboutCaller: string;
  dynamics: string;
  topic: string;
  language: string;
  opening: string;
  briefing: string;
  updatedAt: number;
};

function readActiveCallContext(): ActiveCallContext | null {
  try {
    const value = JSON.parse(localStorage.getItem("voxora-active-call-context") || "null");
    return value && typeof value.briefing === "string" && value.briefing.trim()
      ? value as ActiveCallContext
      : null;
  } catch { return null; }
}

function VoicePlayground() {
  const [input, setInput] = useState("");
  const [reply, setReply] = useState("Hi! I’m VOXORA. Send a message or use the microphone to start talking.");
  type ChatMessage = { role: "user" | "assistant"; content: string };
  type SavedConversation = { id: string; title: string; messages: ChatMessage[]; updatedAt: number };
  const [savedConversations, setSavedConversations] = useState<SavedConversation[]>(() => {
    try {
      if (localStorage.getItem("voxora-save-history") === "false") return [];
      const parsed = JSON.parse(localStorage.getItem("voxora-conversations") || "[]");
      if (!Array.isArray(parsed)) return [];
      return parsed.filter((chat) => chat && typeof chat.id === "string" &&
        Array.isArray(chat.messages)).slice(0, 20);
    } catch { return []; }
  });
  const [activeConversationId, setActiveConversationId] = useState(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem("voxora-conversations") || "[]");
      return Array.isArray(parsed) && typeof parsed[0]?.id === "string" ? parsed[0].id : "main";
    } catch { return "main"; }
  });
  const [history, setHistory] = useState<ChatMessage[]>(() => {
    try {
      if (localStorage.getItem("voxora-save-history") === "false") return [];
      const chats = JSON.parse(localStorage.getItem("voxora-conversations") || "[]");
      if (Array.isArray(chats) && chats.length && Array.isArray(chats[0].messages)) return chats[0].messages.slice(-12);
      const saved = localStorage.getItem("voxora-chat-history");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.filter((item) =>
        item && (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string"
      ).slice(-12) : [];
    } catch { return []; }
  });
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [remember, setRemember] = useState(() => {
    try { return localStorage.getItem("voxora-save-history") !== "false"; }
    catch { return false; }
  });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [voiceName, setVoiceName] = useState("");
  const [personality, setPersonality] = useState("friendly");
  const [activeCallContext, setActiveCallContext] = useState<ActiveCallContext | null>(readActiveCallContext);

  useEffect(() => {
    const syncCallContext = () => setActiveCallContext(readActiveCallContext());
    window.addEventListener("voxora-call-context-updated", syncCallContext);
    return () => window.removeEventListener("voxora-call-context-updated", syncCallContext);
  }, []);

  function clearActiveCallContext() {
    try { localStorage.removeItem("voxora-active-call-context"); } catch { /* storage may be unavailable */ }
    setActiveCallContext(null);
    setNotice("Caller briefing disconnected from voice chat.");
    window.dispatchEvent(new Event("voxora-call-context-updated"));
  }
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const liveModeRef = useRef(false);
  const loadingRef = useRef(false);
  const speakingRef = useRef(false);
  const recognitionActiveRef = useRef(false);
  const manualInterruptRef = useRef(false);
  const listenTimerRef = useRef<number | null>(null);

  function scheduleListening(delay = 300) {
    if (listenTimerRef.current !== null) window.clearTimeout(listenTimerRef.current);
    listenTimerRef.current = window.setTimeout(() => {
      listenTimerRef.current = null;
      if (liveModeRef.current && !manualInterruptRef.current && !loadingRef.current && !speakingRef.current) startListening();
    }, delay);
  }

  useEffect(() => {
    try {
      if (remember) {
        localStorage.setItem("voxora-save-history", "true");
        localStorage.setItem("voxora-chat-history", JSON.stringify(history));
        setSavedConversations((current) => {
          const existing = current.find((chat) => chat.id === activeConversationId);
          const firstUser = history.find((item) => item.role === "user")?.content || "";
          const title = firstUser ? firstUser.slice(0, 42) + (firstUser.length > 42 ? "…" : "") : "New conversation";
          const updated: SavedConversation = {
            id: activeConversationId, title, messages: history.slice(-12),
            updatedAt: Date.now()
          };
          return [updated, ...current.filter((chat) => chat.id !== activeConversationId)]
            .slice(0, 20);
        });
      } else {
        localStorage.setItem("voxora-save-history", "false");
        localStorage.removeItem("voxora-chat-history");
        localStorage.removeItem("voxora-conversations");
        setSavedConversations([]);
      }
    } catch { setNotice("This browser could not update conversation storage on this device."); }
  }, [history, remember, activeConversationId]);

  useEffect(() => {
    try {
      if (remember) localStorage.setItem("voxora-conversations", JSON.stringify(savedConversations));
    } catch { setNotice("Storage is full. Consider clearing older conversations."); }
  }, [savedConversations, remember]);

  function startNewConversation() {
    if (loadingRef.current) return;
    stopSpeaking();
    if (listenTimerRef.current !== null) window.clearTimeout(listenTimerRef.current);
    listenTimerRef.current = null;
    if (liveModeRef.current) toggleLiveMode();
    const id = `chat-${Date.now()}`;
    setActiveConversationId(id);
    setHistory([]);
    setReply("A fresh conversation. What would you like to talk about?");
    setInput("");
    setNotice("Started a new conversation.");
  }

  function openConversation(chat: SavedConversation) {
    if (loadingRef.current || chat.id === activeConversationId) return;
    stopSpeaking();
    if (liveModeRef.current) toggleLiveMode();
    setActiveConversationId(chat.id);
    setHistory(chat.messages.slice(-12));
    const assistantMessages = chat.messages.filter((item) => item.role === "assistant");
    setReply(assistantMessages[assistantMessages.length - 1]?.content ||
      "Pick up where you left off. What would you like to discuss?");
    setInput("");
    setNotice("Conversation opened.");
  }

  function deleteConversation(id: string) {
    const remaining = savedConversations.filter((chat) => chat.id !== id);
    setSavedConversations(remaining);
    if (id === activeConversationId) {
      const next = remaining[0];
      if (next) openConversation(next);
      else {
        setActiveConversationId(`chat-${Date.now()}`);
        setHistory([]);
        setReply("Your conversation was deleted. Start a fresh one.");
      }
    }
  }

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const updateVoices = () => setVoices(window.speechSynthesis.getVoices());
    updateVoices();
    window.speechSynthesis.onvoiceschanged = updateVoices;
    return () => { window.speechSynthesis.onvoiceschanged = null; };
  }, []);

  function stopSpeaking() {
    window.speechSynthesis?.cancel();
    speakingRef.current = false;
    setSpeaking(false);
  }

  function startListening() {
    const SpeechRecognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice("Live voice input is not supported in this browser. Try device dictation or type your message.");
      setLiveMode(false);
      liveModeRef.current = false;
      return;
    }
    if (loadingRef.current || speakingRef.current || recognitionActiveRef.current) return;
    try {
      const recognition = new SpeechRecognition();
      recognitionRef.current = recognition;
      recognitionActiveRef.current = true;
      recognition.lang = "en-NG";
      recognition.interimResults = false;
      recognition.onresult = (event) => {
        const transcript = event.results[0]?.[0]?.transcript ?? "";
        recognitionActiveRef.current = false;
        try { recognition.stop(); } catch { /* recognition may already have stopped */ }
        if (transcript.trim()) void sendMessage(transcript);
      };
      recognition.onerror = () => {
        recognitionActiveRef.current = false;
        setListening(false);
        if (!liveModeRef.current) setNotice("Microphone input was interrupted. Check microphone permission and try again.");
      };
      recognition.onend = () => {
        recognitionActiveRef.current = false;
        setListening(false);
        if (liveModeRef.current && !manualInterruptRef.current && !loadingRef.current && !speakingRef.current) scheduleListening(350);
      };
      setNotice("");
      setListening(true);
      recognition.start();
    } catch {
      recognitionActiveRef.current = false;
      setListening(false);
      setNotice("The microphone could not start. Check permission and try again.");
    }
  }

  function speakText(text: string) {
    if (!("speechSynthesis" in window)) {
      setNotice("Spoken playback is not supported in this browser.");
      return;
    }
    stopSpeaking();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "en-NG";
    const selectedVoice = voices.find((voice) => voice.name === voiceName);
    if (selectedVoice) utterance.voice = selectedVoice;
    utterance.onstart = () => {
      speakingRef.current = true;
      setSpeaking(true);
    };
    utterance.onend = () => {
      speakingRef.current = false;
      setSpeaking(false);
      if (liveModeRef.current && !manualInterruptRef.current) scheduleListening(300);
    };
    utterance.onerror = () => {
      speakingRef.current = false;
      setSpeaking(false);
      if (liveModeRef.current && !manualInterruptRef.current) scheduleListening(300);
    };
    window.speechSynthesis.speak(utterance);
  }

  async function copyReply() {
    try {
      await navigator.clipboard.writeText(reply);
      setNotice("VOXORA's reply copied.");
    } catch {
      setNotice("Copy isn't available in this browser. You can select the reply text instead.");
    }
  }

  async function regenerateResponse() {
    if (loadingRef.current) return;
    const lastUserIndex = history.map((item) => item.role).lastIndexOf("user");
    if (lastUserIndex < 0) return;
    const context = history.slice(0, lastUserIndex + 1);
    loadingRef.current = true;
    setLoading(true);
    setReply("Thinking of another way to answer…");
    setNotice("");
    stopSpeaking();
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: context, personality, callContext: activeCallContext })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "The AI service is not ready yet.");
      setReply(data.reply);
      setHistory([...context, { role: "assistant" as const, content: data.reply }].slice(-12));
      if (autoSpeak || liveModeRef.current) speakText(data.reply);
      setNotice("Here's another answer to your last message.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to reach VOXORA right now.";
      setReply("I couldn't regenerate the response. Please try again.");
      setNotice(message);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  async function sendMessage(message = input) {
    const clean = message.trim().slice(0, 2000);
    if (!clean || loadingRef.current) return;
    const nextHistory = [...history, { role: "user" as const, content: clean }].slice(-12);
    setInput("");
    setHistory(nextHistory);
    setReply("Thinking…");
    setLoading(true);
    loadingRef.current = true;
    setNotice("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextHistory, personality, callContext: activeCallContext })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "The AI service is not ready yet.");
      setReply(data.reply);
      setHistory([...nextHistory, { role: "assistant" as const, content: data.reply }].slice(-12));
      if (autoSpeak || liveModeRef.current) speakText(data.reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to reach VOXORA right now.";
      setReply("I couldn't reach the AI service. Please try again in a moment.");
      setNotice(message);
      if (liveModeRef.current) window.setTimeout(() => startListening(), 500);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }

  function interruptAndListen() {
    manualInterruptRef.current = true;
    if (listenTimerRef.current !== null) {
      window.clearTimeout(listenTimerRef.current);
      listenTimerRef.current = null;
    }
    try { recognitionRef.current?.stop(); } catch { /* no active recognition */ }
    recognitionActiveRef.current = false;
    stopSpeaking();
    if (liveModeRef.current) {
      setNotice("Speech interrupted. Speak now.");
      listenTimerRef.current = window.setTimeout(() => {
        listenTimerRef.current = null;
        manualInterruptRef.current = false;
        startListening();
      }, 250);
    } else {
      setNotice("Speech interrupted. You can speak now.");
      listenTimerRef.current = window.setTimeout(() => {
        listenTimerRef.current = null;
        manualInterruptRef.current = false;
        startListening();
      }, 250);
    }
  }

  function toggleLiveMode() {
    const next = !liveModeRef.current;
    liveModeRef.current = next;
    setLiveMode(next);
    if (next) {
      manualInterruptRef.current = false;
      stopSpeaking();
      setNotice("Live voice is on. Speak after the microphone starts; VOXORA will answer aloud and listen again.");
      startListening();
    } else {
      manualInterruptRef.current = false;
      if (listenTimerRef.current !== null) window.clearTimeout(listenTimerRef.current);
      listenTimerRef.current = null;
      recognitionActiveRef.current = false;
      recognitionRef.current?.stop();
      stopSpeaking();
      setListening(false);
      setNotice("Live voice is off.");
    }
  }

  function clearConversation() {
    manualInterruptRef.current = false;
    if (listenTimerRef.current !== null) window.clearTimeout(listenTimerRef.current);
    listenTimerRef.current = null;
    recognitionActiveRef.current = false;
    recognitionRef.current?.stop();
    stopSpeaking();
    setLiveMode(false);
    liveModeRef.current = false;
    setHistory([]);
    setSavedConversations([]);
    setActiveConversationId(`chat-${Date.now()}`);
    setReply("Hi! I’m VOXORA. Send a message or use the microphone to start talking.");
    setInput("");
    setNotice("This conversation has been cleared from this browser.");
    try { localStorage.removeItem("voxora-chat-history"); localStorage.removeItem("voxora-conversations"); } catch { /* storage may be unavailable */ }
  }

  return (
    <section className="playground-section section-wrap" id="try-voxora">
      <div className="playground-heading">
        <span className="eyebrow">TRY THE EXPERIENCE</span>
        <h2>Say something.<br /><span>Start a conversation.</span></h2>
        <p>Talk or type and get a real AI response. Live voice and available voices depend on your browser and device.</p>
      </div>
      <div className="playground-card">
        <div className="playground-top"><span><i className="live-dot" /> VOXORA AI</span><small>{loading ? "THINKING" : liveMode ? "LIVE VOICE" : "VOICE CHAT"}</small></div>
        <div className={listening ? "demo-orb is-listening" : "demo-orb"}><AudioWaveform size={34} /></div>
        <p className="demo-status">{listening ? "Listening… speak now" : speaking ? "Speaking…" : loading ? "VOXORA is thinking…" : liveMode ? "Live voice is ready" : "Your conversation starts here"}</p>
        <div className="conversation-library">
          <div className="conversation-library-heading">
            <div><span>YOUR SPACE</span><strong>Conversations</strong></div>
            <button type="button" onClick={startNewConversation} disabled={loading}><Sparkles size={14} /> New chat</button>
          </div>
          {remember && savedConversations.length > 0 ? (
            <div className="conversation-list">
              {savedConversations.map((chat) => (
                <div className={chat.id === activeConversationId ? "conversation-item is-current" : "conversation-item"} key={chat.id}>
                  <button type="button" className="conversation-open" onClick={() => openConversation(chat)} disabled={loading}>
                    <span>{chat.title}</span><small>{chat.messages.length} messages</small>
                  </button>
                  <button type="button" className="conversation-delete" onClick={() => deleteConversation(chat.id)} aria-label={`Delete ${chat.title}`} disabled={loading}><X size={14} /></button>
                </div>
              ))}
            </div>
          ) : <p className="conversation-empty">{remember ? "Your saved conversations will appear here." : "Turn on local saving to keep a conversation list on this device."}</p>}
          <small className="conversation-limit">Up to 20 conversations · stored only on this device</small>
        </div>
        <div className="demo-tools">
          <button type="button" className={liveMode ? "demo-tool is-active" : "demo-tool"} onClick={toggleLiveMode} aria-pressed={liveMode}><Mic size={14} /> Live voice {liveMode ? "on" : "off"}</button>
          <button type="button" className={autoSpeak ? "demo-tool is-active" : "demo-tool"} onClick={() => setAutoSpeak(!autoSpeak)} aria-pressed={autoSpeak}><Volume2 size={14} /> Auto-speak {autoSpeak ? "on" : "off"}</button>
          <button type="button" className="demo-tool" onClick={clearConversation} disabled={loading}>Clear chat</button>
        </div>
        {activeCallContext && (
          <div className="active-call-context">
            <div><span>CALL BRIEFING ACTIVE</span><strong>{activeCallContext.callerName || "Saved caller"} · {activeCallContext.dynamics || "Conversation context"}</strong>
              <small>{activeCallContext.topic || "Using the saved conversation briefing"}</small></div>
            <button type="button" onClick={clearActiveCallContext}>Disconnect</button>
          </div>
        )}
        <label className="voice-picker">Conversation style
          <select value={personality} onChange={(event) => setPersonality(event.target.value)}>
            <option value="friendly">Friendly · warm and natural</option>
            <option value="professional">Professional · clear and focused</option>
            <option value="funny">Funny · playful and witty</option>
            <option value="calm">Calm · gentle and reassuring</option>
          </select>
        </label>
        <label className="voice-picker">Assistant voice
          <select value={voiceName} onChange={(event) => setVoiceName(event.target.value)}>
            <option value="">Device default voice</option>
            {voices.map((voice) => <option key={voice.name + voice.lang} value={voice.name}>{voice.name} · {voice.lang}</option>)}
          </select>
        </label>
        <div className={speaking ? "demo-reply is-speaking" : "demo-reply"}><span>VOXORA</span><p>{reply}</p><button type="button" onClick={() => speaking ? stopSpeaking() : speakText(reply)} aria-label={speaking ? "Stop speaking" : "Speak reply"} disabled={loading}><Volume2 size={17} />{speaking && <X size={13} />}</button></div>
        <div className="reply-actions">
          <button type="button" onClick={copyReply} disabled={loading}><Copy size={14} /> Copy</button>
          <button type="button" onClick={regenerateResponse} disabled={loading || !history.some((item) => item.role === "user")}><RefreshCw size={14} /> Regenerate</button>
        </div>
        <div className="conversation-starters" aria-label="Conversation starters">
          <span>TRY ASKING</span>
          <button type="button" onClick={() => void sendMessage("Give me one useful idea I can try today.")} disabled={loading || liveMode}>An idea for today</button>
          <button type="button" onClick={() => void sendMessage("Teach me something interesting in a simple way.")} disabled={loading || liveMode}>Teach me something</button>
          <button type="button" onClick={() => void sendMessage("Help me think through something on my mind.")} disabled={loading || liveMode}>Talk something through</button>
        </div>
        {speaking && <button type="button" className="interrupt-button" onClick={interruptAndListen}><Mic size={16} /> Interrupt & speak</button>}
        <form className="demo-form" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Type a message…" aria-label="Type a message" maxLength={2000} disabled={loading || liveMode} />
          <button type="button" className="demo-mic" onClick={startListening} disabled={listening || loading || liveMode} aria-label="Start voice input"><Mic size={19} /></button>
          <button type="submit" className="demo-send" aria-label="Send message" disabled={loading || !input.trim()}><ArrowRight size={18} /></button>
        </form>
        <label className="memory-setting">
          <input type="checkbox" checked={remember} onChange={(event) => setRemember(event.target.checked)} />
          <span>Save recent conversations on this device</span>
        </label>
        {notice && <small className="demo-note">{notice}</small>}
        <small className="demo-disclaimer">Conversation history stays in this browser on this device when saving is on. Turn it off to remove the saved history. Voice input and playback depend on browser support.</small>
      </div>
    </section>
  );
}
function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);

  function joinList(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!email.trim()) return;
    window.location.href = `mailto:hello@voxora.app?subject=VOXORA%20early%20access&body=Please%20contact%20me%20at%20${encodeURIComponent(email.trim())}`;
    setSubmitted(true);
  }

  return (
    <main>
      <header className="topbar">
        <a className="brand" href="#home" aria-label="VOXORA home">
          <span className="brand-mark"><AudioLines size={20} strokeWidth={2.3} /></span>
          <span>VOXORA</span>
        </a>
        <nav className={menuOpen ? "nav nav-open" : "nav"}>
          <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
          <a href="#how" onClick={() => setMenuOpen(false)}>How it works</a>
          <a href="#voice-studio" onClick={() => setMenuOpen(false)}>Voice Studio</a>
          <a href="#privacy" onClick={() => setMenuOpen(false)}>Privacy</a>
          <a className="nav-cta" href="#early-access" onClick={() => setMenuOpen(false)}>Get early access <ArrowRight size={15} /></a>
        </nav>
        <button className="menu-toggle" onClick={() => setMenuOpen(!menuOpen)} aria-label="Toggle navigation">
          {menuOpen ? <X size={22} /> : <Menu size={22} />}
        </button>
      </header>

      <section className="hero section-wrap" id="home">
        <div className="hero-copy">
          <div className="eyebrow"><span className="live-dot" /> A new way to talk with AI</div>
          <h1>Less typing.<br /><span>More talking.</span></h1>
          <p className="hero-sub">A more natural kind of AI conversation is on the way. Meet VOXORA — voice-first, thoughtfully designed, and built around you.</p>
          <div className="hero-actions">
            <a className="button button-primary" href="#early-access">Get early access <ArrowRight size={17} /></a>
            <a className="text-link" href="#try-voxora">Try the demo <ArrowDown size={15} /></a>
          </div>
          <div className="hero-note"><ShieldCheck size={15} /> Built with privacy in mind</div>
        </div>

        <div className="visual-stage" aria-label="Abstract voice conversation illustration">
          <div className="orb-glow" />
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="voice-card">
            <div className="voice-card-top"><span className="tiny-status"><i /> VOICE SESSION</span><span className="session-time">00:24</span></div>
            <div className="voice-orb"><div className="orb-core" /><span /><span /><span /></div>
            <div className="waveform" aria-hidden="true">
              {Array.from({ length: 35 }, (_, i) => <i key={i} style={{ height: `${12 + Math.abs(Math.sin(i * 0.72) * 37 + Math.cos(i * 0.29) * 19)}px` }} />)}
            </div>
            <div className="voice-label">Listening to you<span>● ● ●</span></div>
            <div className="voice-controls"><span><Volume2 size={17} /></span><span className="mic-control"><Mic size={20} /></span><span><Headphones size={17} /></span></div>
          </div>
          <div className="float-pill pill-top"><Sparkles size={14} /> Natural conversations</div>
          <div className="float-pill pill-bottom"><span className="secure-icon"><LockKeyhole size={13} /></span> Your space, your voice</div>
          <div className="stage-caption">A conversation that feels more human.</div>
        </div>
      </section>

      <CallWorkspace />
      <AIPhoneCall />
      <LiveCoach />
      <VoiceStudio />
      <ClonedVoiceChat />
      <VoicePlayground />\n\n      <section className="trust-strip">
        <div><span className="strip-icon"><Mic size={17} /></span><span>Voice-first experience</span></div>
        <div><span className="strip-icon"><ShieldCheck size={17} /></span><span>Privacy-conscious by design</span></div>
        <div><span className="strip-icon"><Sparkles size={17} /></span><span>Made for natural interaction</span></div>
      </section>

      <section className="features section-wrap" id="features">
        <div className="section-heading">
          <span className="eyebrow">THE VOXORA EXPERIENCE</span>
          <h2>Conversation should<br /><span>feel effortless.</span></h2>
          <p>Technology should make talking easier, not make you learn another complicated tool.</p>
        </div>
        <div className="feature-grid">
          {features.map(({ icon: Icon, title, text }, index) => (
            <article className="feature-card" key={title}>
              <div className="feature-icon"><Icon size={21} /></div>
              <span className="feature-number">0{index + 1}</span>
              <h3>{title}</h3>
              <p>{text}</p>
            </article>
          ))}
        </div>
      </section>

      <section className="how-section" id="how">
        <div className="section-wrap how-inner">
          <div className="how-copy">
            <span className="eyebrow">MADE TO FEEL SIMPLE</span>
            <h2>Your voice.<br /><span>Your pace.</span></h2>
            <p>VOXORA is being shaped around a simple idea: start a conversation, speak freely, and stay in the moment.</p>
            <div className="steps">
              <div className="step"><span>01</span><div><b>Open your space</b><small>A clean, focused place to begin.</small></div></div>
              <div className="step"><span>02</span><div><b>Speak naturally</b><small>Use your voice to share what is on your mind.</small></div></div>
              <div className="step"><span>03</span><div><b>Keep the flow going</b><small>Stay with the conversation, without the clutter.</small></div></div>
            </div>
          </div>
          <div className="quote-panel">
            <div className="quote-glow" />
            <AudioWaveform size={31} className="quote-wave" />
            <p>“The best interface is the one that lets you forget you're using one.”</p>
            <span>THE VOXORA IDEA</span>
            <div className="quote-bars">{Array.from({ length: 22 }, (_, i) => <i key={i} style={{ height: `${10 + (Math.sin(i * 0.9) + 1) * 25}px` }} />)}</div>
          </div>
        </div>
      </section>

      <section className="privacy-section section-wrap" id="privacy">
        <div className="privacy-symbol"><LockKeyhole size={27} /></div>
        <div><span className="eyebrow">PRIVACY MATTERS</span><h2>Trust is part of<br /><span>the experience.</span></h2><p>VOXORA is being developed with a privacy-conscious approach. We aim to keep controls understandable and be transparent about how information is handled.</p></div>
        <div className="privacy-points"><div><Check size={17} /> Clear, understandable controls</div><div><Check size={17} /> No unnecessary complexity</div><div><Check size={17} /> Privacy considered from the start</div></div>
      </section>

      <section className="access-section" id="early-access">
        <div className="access-glow" />
        <div className="access-content">
          <span className="eyebrow">BE PART OF WHAT'S NEXT</span>
          <h2>Ready to hear<br />what's possible?</h2>
          <p>VOXORA is at the beginning of its journey. Leave your email to express interest in early access.</p>
          <form className="access-form" onSubmit={joinList}>
            <input type="email" required placeholder="Enter your email address" value={email} onChange={(e) => setEmail(e.target.value)} aria-label="Email address" />
            <button className="button button-primary" type="submit">I'm interested <ArrowRight size={16} /></button>
          </form>
          {submitted && <small className="form-note">Your email app should open with an early-access message ready to send.</small>}
          <small className="form-note">No mailing list is connected yet. This prototype uses your email app to send the request.</small>
        </div>
      </section>

      <footer className="footer">
        <a className="brand" href="#home"><span className="brand-mark"><AudioLines size={19} /></span><span>VOXORA</span></a>
        <span>Thoughtful conversations start here.</span>
        <span>© {new Date().getFullYear()} VOXORA</span>
      </footer>
    </main>
  );
}

export default App;