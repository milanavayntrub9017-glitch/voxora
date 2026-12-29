import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  ArrowDown, ArrowRight, AudioLines, AudioWaveform, Check,
  Headphones, LockKeyhole, Menu, Mic, ShieldCheck, Sparkles,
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

function VoicePlayground() {
  const [input, setInput] = useState("");
  const [reply, setReply] = useState("Hi! I’m VOXORA. Send a message or use the microphone to start talking.");
  const [history, setHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>(() => {
    try {
      const saved = localStorage.getItem("voxora-chat-history");
      const parsed = saved ? JSON.parse(saved) : [];
      return Array.isArray(parsed) ? parsed.filter((item) =>
        item && (item.role === "user" || item.role === "assistant") &&
        typeof item.content === "string"
      ).slice(-12) : [];
    } catch {
      return [];
    }
  });
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState("");
  const [autoSpeak, setAutoSpeak] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem("voxora-chat-history", JSON.stringify(history));
    } catch {
      setNotice("This browser could not save your conversation on this device.");
    }
  }, [history]);

  async function sendMessage(message = input) {
    const clean = message.trim().slice(0, 2000);
    if (!clean || loading) return;
    const nextHistory = [...history, { role: "user" as const, content: clean }].slice(-12);
    setInput("");
    setHistory(nextHistory);
    setReply("Thinking…");
    setLoading(true);
    setNotice("");
    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextHistory })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "The AI service is not ready yet.");
      setReply(data.reply);
      setHistory([...nextHistory, { role: "assistant" as const, content: data.reply }].slice(-12));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to reach VOXORA right now.";
      setReply("I couldn't reach the AI service. Please try again in a moment.");
      setNotice(message);
    } finally {
      setLoading(false);
    }
  }

  function startListening() {
    const SpeechRecognition = (window as SpeechWindow).SpeechRecognition || (window as SpeechWindow).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setNotice("Voice input is not supported in this browser. Try device dictation or type your message.");
      return;
    }
    const recognition = new SpeechRecognition();
    recognition.lang = "en-NG";
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? "";
      if (transcript) void sendMessage(transcript);
    };
    recognition.onerror = () => {
      setListening(false);
      setNotice("Microphone input was interrupted. Check microphone permission and try again.");
    };
    recognition.onend = () => setListening(false);
    setNotice("");
    setListening(true);
    recognition.start();
  }

  function clearConversation() {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
    setHistory([]);
    setReply("Hi! I’m VOXORA. Send a message or use the microphone to start talking.");
    setInput("");
    setNotice("This conversation has been cleared from this browser.");
  }

  function speakReply() {
    if (!("speechSynthesis" in window)) {
      setNotice("Spoken playback is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(reply);
    utterance.lang = "en-NG";
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
  }

  return (
    <section className="playground-section section-wrap" id="try-voxora">
      <div className="playground-heading">
        <span className="eyebrow">TRY THE EXPERIENCE</span>
        <h2>Say something.<br /><span>Start a conversation.</span></h2>
        <p>Talk or type and get a real AI response. Browser voice support may vary by device.</p>
      </div>
      <div className="playground-card">
        <div className="playground-top"><span><i className="live-dot" /> VOXORA AI</span><small>{loading ? "THINKING" : "VOICE CHAT"}</small></div>
        <div className={listening ? "demo-orb is-listening" : "demo-orb"}><AudioWaveform size={34} /></div>
        <p className="demo-status">{listening ? "Listening… speak now" : speaking ? "Speaking…" : loading ? "VOXORA is thinking…" : "Your conversation starts here"}</p>
        <div className="demo-tools">
          <button type="button" className={autoSpeak ? "demo-tool is-active" : "demo-tool"} onClick={() => setAutoSpeak(!autoSpeak)} aria-pressed={autoSpeak}>
            <Volume2 size={14} /> Auto-speak {autoSpeak ? "on" : "off"}
          </button>
          <button type="button" className="demo-tool" onClick={clearConversation} disabled={loading}>Clear chat</button>
        </div>
        <div className="demo-reply"><span>VOXORA</span><p>{reply}</p><button type="button" onClick={speakReply} aria-label="Speak reply" disabled={loading}><Volume2 size={17} /></button></div>
        <form className="demo-form" onSubmit={(event) => { event.preventDefault(); void sendMessage(); }}>
          <input value={input} onChange={(event) => setInput(event.target.value)} placeholder="Type a message…" aria-label="Type a message" maxLength={2000} disabled={loading} />
          <button type="button" className="demo-mic" onClick={startListening} disabled={listening || loading} aria-label="Start voice input"><Mic size={19} /></button>
          <button type="submit" className="demo-send" aria-label="Send message" disabled={loading || !input.trim()}><ArrowRight size={18} /></button>
        </form>
        {notice && <small className="demo-note">{notice}</small>}
        <small className="demo-disclaimer">Recent messages are saved only in this browser on this device. Clear chat removes them here. Voice input and playback depend on browser support.</small>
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