import { useState } from "react";
import type { FormEvent } from "react";
import { AudioWaveform, FileAudio, LoaderCircle, ShieldCheck, Sparkles, Upload, Volume2 } from "lucide-react";
import "./voice-studio.css";

type ChatMessage = { role: "user" | "assistant"; content: string };

export default function ClonedVoiceChat() {
  const [profile, setProfile] = useState<File | null>(null);
  const [consent, setConsent] = useState(false);
  const [input, setInput] = useState("");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [reply, setReply] = useState("");
  const [audioUrl, setAudioUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const clean = input.trim().slice(0, 2000);
    if (!clean || !profile || !consent || busy) return;

    const nextMessages = [...messages, { role: "user" as const, content: clean }].slice(-12);
    setMessages(nextMessages);
    setInput("");
    setReply("");
    setNotice("VOXORA is preparing a response…");
    setBusy(true);
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");

    try {
      const chatResponse = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: nextMessages, personality: "friendly" })
      });
      const chatData = await chatResponse.json() as { reply?: string; error?: string };
      if (!chatResponse.ok || !chatData.reply) {
        throw new Error(chatData.error || "VOXORA could not prepare a reply.");
      }

      setReply(chatData.reply);
      const speechForm = new FormData();
      speechForm.append("profile", profile, profile.name);
      speechForm.append("text", chatData.reply);
      speechForm.append("speed", "1");

      setNotice("Response ready. Generating audio with your selected voice…");
      const speechResponse = await fetch("/api/generate-speech", {
        method: "POST",
        body: speechForm
      });
      if (!speechResponse.ok) {
        const data = await speechResponse.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "The reply was created, but voice generation failed.");
      }
      const audioBlob = await speechResponse.blob();
      if (!audioBlob.size) throw new Error("The generated voice recording was empty. Please try again.");
      setAudioUrl(URL.createObjectURL(audioBlob));
      const completedMessages: ChatMessage[] = [...nextMessages, { role: "assistant" as const, content: chatData.reply }].slice(-12);
      setMessages(completedMessages);
      setNotice("Your AI reply is ready in the selected voice.");
    } catch (error) {
      setMessages(nextMessages);
      setNotice(error instanceof Error ? error.message : "VOXORA could not complete the voice reply.");
    } finally {
      setBusy(false);
    }
  }

  function clearConversation() {
    if (busy) return;
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    setMessages([]);
    setReply("");
    setInput("");
    setNotice("This cloned-voice conversation has been cleared from this page.");
  }

  return (
    <section className="voice-studio section-wrap" id="cloned-voice-chat">
      <div className="voice-studio-heading">
        <span className="eyebrow">VOXORA · VOICE CONVERSATION</span>
        <h2>Talk with AI.<br /><span>Hear your chosen voice.</span></h2>
        <p>Choose a voice profile you have permission to use. VOXORA will generate an AI response and speak it with that profile.</p>
      </div>
      <div className="voice-studio-grid">
        <article className="voice-studio-card">
          <div className="voice-studio-card-heading">
            <span className="voice-studio-icon"><FileAudio size={19} /></span>
            <div><span>VOICE PROFILE</span><h3>Select your voice</h3></div>
          </div>
          <label className="voice-studio-label">Saved F5-TTS profile (.zip)
            <span className="voice-studio-file">
              <Upload size={17} />
              <span>{profile ? profile.name : "Choose your saved profile ZIP"}</span>
              <input type="file" accept=".zip,application/zip,application/x-zip-compressed" onChange={(event) => setProfile(event.target.files?.[0] || null)} />
            </span>
          </label>
          <label className="voice-studio-consent">
            <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
            <span>I am the speaker or have explicit permission to use this voice profile for AI-generated speech.</span>
          </label>
          <div className="voice-studio-privacy">
            <ShieldCheck size={17} />
            <p>Your ZIP is sent to the connected F5-TTS Space only when a reply is generated. It is not saved to VOXORA's database. Select it again after refreshing this page.</p>
          </div>
          <button type="button" className="voice-studio-button" onClick={clearConversation} disabled={busy}>Clear conversation</button>
        </article>

        <article className="voice-studio-card">
          <div className="voice-studio-card-heading">
            <span className="voice-studio-icon"><AudioWaveform size={19} /></span>
            <div><span>AI CONVERSATION</span><h3>Start talking</h3></div>
          </div>
          <div className="voice-studio-audio">
            {messages.length ? messages.map((message, index) => (
              <div key={index}>
                <strong>{message.role === "user" ? "You" : "VOXORA"}</strong>
                <p>{message.content}</p>
              </div>
            )) : <p>Your conversation will appear here. Send a message to get an AI reply in your selected voice.</p>}
          </div>
          {reply && !messages.some((message) => message.role === "assistant" && message.content === reply) && (
            <div className="voice-studio-audio"><strong>VOXORA reply</strong><p>{reply}</p></div>
          )}
          {audioUrl && <div className="voice-studio-audio">
            <div><Volume2 size={17} /><strong>Generated voice reply</strong></div>
            <audio controls src={audioUrl}>Your browser does not support audio playback.</audio>
            <a href={audioUrl} download="voxora-ai-voice-reply.wav">Download voice reply</a>
          </div>}
          <form onSubmit={sendMessage}>
            <label className="voice-studio-label">Your message
              <textarea value={input} onChange={(event) => setInput(event.target.value)} rows={3} maxLength={2000} placeholder="Type what you want to say to VOXORA…" disabled={busy} />
            </label>
            <button className="voice-studio-button" type="submit" disabled={!profile || !consent || !input.trim() || busy}>
              {busy ? <><LoaderCircle className="voice-studio-spin" size={16} /> Working…</> : <><Sparkles size={16} /> Send & generate voice reply</>}
            </button>
          </form>
          {notice && <p className="voice-studio-error" role="status">{notice}</p>}
        </article>
      </div>
      <p className="voice-studio-license">This is a turn-by-turn voice-response prototype, not a live phone call. F5-TTS pretrained weights are subject to CC-BY-NC terms; keep this deployment non-commercial unless you obtain the appropriate licence. Hugging Face free Space limits may apply.</p>
    </section>
  );
}
