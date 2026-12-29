import { useEffect, useRef, useState } from "react";
import { AudioLines, Mic, MicOff, Sparkles, Square, LoaderCircle, Trash2 } from "lucide-react";

type ActiveCallContext = {
  callerName?: string;
  yourName?: string;
  aboutYou?: string;
  aboutCaller?: string;
  dynamics?: string;
  topic?: string;
  language?: string;
  opening?: string;
  briefing?: string;
  updatedAt?: number;
};

function readContext(): ActiveCallContext | null {
  try {
    const value = JSON.parse(localStorage.getItem("voxora-active-call-context") || "null");
    return value && typeof value.briefing === "string" && value.briefing.trim() ? value : null;
  } catch { return null; }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      if (comma < 0) reject(new Error("The audio clip could not be prepared."));
      else resolve(result.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("The audio clip could not be read."));
    reader.readAsDataURL(blob);
  });
}

export default function LiveCoach() {
  const [consent, setConsent] = useState(false);
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [suggesting, setSuggesting] = useState(false);
  const [transcript, setTranscript] = useState("");
  const [suggestion, setSuggestion] = useState("");
  const [speaking, setSpeaking] = useState(false);
  const [availableVoices, setAvailableVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [selectedVoiceURI, setSelectedVoiceURI] = useState(() => localStorage.getItem("voxora-live-voice") || "");
  const [notice, setNotice] = useState("");
  const [context, setContext] = useState<ActiveCallContext | null>(readContext);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const transcriptRef = useRef("");

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    const loadVoices = () => setAvailableVoices(window.speechSynthesis.getVoices());
    loadVoices();
    window.speechSynthesis.addEventListener("voiceschanged", loadVoices);
    return () => window.speechSynthesis.removeEventListener("voiceschanged", loadVoices);
  }, []);

  useEffect(() => {
    const sync = () => setContext(readContext());
    window.addEventListener("voxora-call-context-updated", sync);
    return () => window.removeEventListener("voxora-call-context-updated", sync);
  }, []);

  useEffect(() => () => {
    try { recorderRef.current?.stop(); } catch { /* already stopped */ }
    streamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  async function transcribeChunk(blob: Blob) {
    if (blob.size < 700) return;
    setTranscribing(true);
    try {
      const audio = await blobToBase64(blob);
      const response = await fetch("/api/transcribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audio, mimeType: blob.type || "audio/webm" })
      });
      const data = await response.json() as { text?: string; error?: string };
      if (!response.ok) throw new Error(data.error || "Audio transcription failed.");
      const clean = (data.text || "").trim();
      if (clean) {
        const next = (transcriptRef.current ? transcriptRef.current + "\n" : "") + clean;
        transcriptRef.current = next.slice(-12000);
        setTranscript(transcriptRef.current);
        setNotice("New speech transcribed. You can request a suggestion when you need one.");
      } else {
        setNotice("Audio reached transcription, but no clear words were detected. Speak closer to the phone and try a full sentence.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not transcribe this audio segment.");
    } finally {
      setTranscribing(false);
    }
  }

  async function startListening() {
    if (!consent) {
      setNotice("Please confirm that everyone whose voice may be captured has agreed.");
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setNotice("Live microphone recording is not supported in this browser. Try the latest Safari or Chrome.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      streamRef.current = stream;
      const candidates = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
      const mimeType = candidates.find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorderRef.current = recorder;
      recorder.ondataavailable = (event) => {
        if (event.data && event.data.size) {
          queueRef.current = queueRef.current.then(() => transcribeChunk(event.data)).catch((error) => {
            setNotice(error instanceof Error ? error.message : "Audio processing stopped unexpectedly.");
          });
        }
      };
      recorder.onerror = () => setNotice("The microphone recording was interrupted. Check permission and try again.");
      recorder.onstop = () => {
        stream.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
        recorderRef.current = null;
        setListening(false);
      };
      recorder.start(4000);
      setListening(true);
      setNotice("Listening in short audio segments. Use speakerphone so the microphone can hear both sides.");
    } catch (error) {
      setNotice(error instanceof Error && error.name === "NotAllowedError"
        ? "Microphone permission was denied. Allow microphone access in your browser settings."
        : "VOXORA could not start the microphone. Check that no other app is blocking it.");
    }
  }

  function stopListening() {
    try {
      if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
      else {
        streamRef.current?.getTracks().forEach((track) => track.stop());
        setListening(false);
      }
    } catch {
      streamRef.current?.getTracks().forEach((track) => track.stop());
      setListening(false);
    }
    setNotice("Microphone stopped. Waiting for the final audio segment to finish transcribing…");
  }

  async function getSuggestion() {
    const recent = transcriptRef.current.trim();
    if (!recent || suggesting) return;
    setSuggesting(true);
    setSuggestion("");
    setNotice("VOXORA is considering the latest conversation and caller briefing…");
    try {
      const response = await fetch("/api/live-coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: recent.slice(-8000), callContext: context })
      });
      const data = await response.json() as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "VOXORA could not prepare a suggestion.");
      setSuggestion(data.reply);
      setNotice("Suggestion ready. Choose what feels right to say in your own words.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not get a live suggestion.");
    } finally {
      setSuggesting(false);
    }
  }

  function speakSuggestion() {
    if (!suggestion.trim()) return;
    if (!("speechSynthesis" in window)) {
      setNotice("Voice playback is not supported in this browser.");
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(suggestion);
    utterance.lang = context?.language === "French" ? "fr-FR"
      : context?.language === "Spanish" ? "es-ES"
      : context?.language === "Igbo" ? "en-NG"
      : context?.language === "Yoruba" ? "en-NG"
      : context?.language === "Hausa" ? "en-NG" : "en-NG";
    const chosenVoice = availableVoices.find((voice) => voice.voiceURI === selectedVoiceURI);
    if (chosenVoice) {
      utterance.voice = chosenVoice;
      utterance.lang = chosenVoice.lang;
    }
    utterance.rate = 0.96;
    utterance.pitch = 1;
    utterance.onstart = () => setSpeaking(true);
    utterance.onend = () => setSpeaking(false);
    utterance.onerror = () => {
      setSpeaking(false);
      setNotice("VOXORA could not play the voice. Check your phone's silent mode and audio output.");
    };
    window.speechSynthesis.speak(utterance);
    setNotice("VOXORA is speaking the suggested reply.");
  }

  function stopSpeaking() {
    window.speechSynthesis?.cancel();
    setSpeaking(false);
  }

  function clearSession() {
    if (listening) stopListening();
    stopSpeaking();
    transcriptRef.current = "";
    setTranscript("");
    setSuggestion("");
    setNotice("Live coaching transcript cleared from this page.");
  }

  return (
    <section className="live-coach section-wrap" id="live-coach">
      <div className="live-coach-heading">
        <span className="eyebrow">VOXORA LIVE COACH · PHASE 3</span>
        <h2>Stay in the moment.<br /><span>Know what to say.</span></h2>
        <p>Capture nearby conversation audio, turn it into text and ask VOXORA for a context-aware suggestion when you need one.</p>
      </div>
      <div className="live-coach-card">
        <div className="live-coach-top">
          <div><span className="live-dot" /> LIVE AUDIO COACH</div>
          <small>{listening ? "MICROPHONE ACTIVE" : transcribing ? "TRANSCRIBING" : "READY"}</small>
        </div>
        <div className={listening ? "live-coach-orb is-active" : "live-coach-orb"}><AudioLines size={30} /></div>
        <p className="live-coach-status">{listening ? "Listening to nearby audio…" : "Microphone is off"}</p>
        {context && <div className="live-coach-context"><strong>Caller briefing connected</strong><span>{context.callerName || "Saved caller"} · {context.dynamics || "Conversation"} · {context.topic || "Context ready"}</span></div>}
        <label className="live-coach-consent">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={listening} />
          <span>I confirm everyone whose voice may be captured has agreed to this transcription and AI assistance.</span>
        </label>
        <div className="live-coach-actions">
          {!listening
            ? <button type="button" className="button button-primary" onClick={() => void startListening()} disabled={!consent}><Mic size={17} /> Start listening</button>
            : <button type="button" className="button button-primary live-stop-button" onClick={stopListening}><Square size={15} /> Stop listening</button>}
          <button type="button" className="live-coach-secondary" onClick={() => void getSuggestion()} disabled={!transcript.trim() || suggesting || listening && !transcript.trim()}>
            {suggesting ? <LoaderCircle size={16} className="call-spin" /> : <Sparkles size={16} />} Get suggestion
          </button>
        </div>
        <label className="live-coach-voice-picker">AI speaking voice
          <select value={selectedVoiceURI} onChange={(event) => { setSelectedVoiceURI(event.target.value); localStorage.setItem("voxora-live-voice", event.target.value); }}>
            <option value="">Default iPhone voice</option>
            {availableVoices.map((voice) => <option key={voice.voiceURI} value={voice.voiceURI}>{voice.name} · {voice.lang}</option>)}
          </select>
          <small>Uses voices installed on your device. The available voices depend on iPhone and browser settings.</small>
        </label>
        <div className="live-coach-columns">
          <div className="live-coach-panel">
            <div className="live-coach-panel-heading"><strong>Live transcript</strong><span>{transcribing ? "Updating…" : transcript ? "Text captured" : "Waiting for speech"}</span></div>
            <div className="live-coach-transcript">{transcript || "Your transcribed conversation will appear here in short segments. For best results, place the phone nearby and use speakerphone."}</div>
          </div>
          <div className="live-coach-panel live-coach-suggestion">
            <div className="live-coach-panel-heading"><strong>Suggested response</strong><Sparkles size={15} /></div>
            <div className="live-coach-transcript">{suggestion || "When you have enough context, tap “Get suggestion”. VOXORA will use the active caller briefing if one is connected."}</div>
            {suggestion && <div className="live-coach-voice-actions">
              <button type="button" className="live-coach-secondary" onClick={speaking ? stopSpeaking : speakSuggestion}>
                {speaking ? <Square size={15} /> : <AudioLines size={16} />} {speaking ? "Stop voice" : "Speak suggestion"}
              </button>
            </div>}
          </div>
        </div>
        <div className="live-coach-footer">
          <button type="button" className="live-coach-clear" onClick={clearSession}><Trash2 size={14} /> Clear session</button>
          <p>{notice || "Audio is processed in 4-second segments for transcription. Suggestions are spoken only when you tap Speak suggestion."}</p>
        </div>
        <p className="live-coach-disclaimer"><MicOff size={14} /> This is microphone-based coaching, not a connected phone call. It cannot directly access cellular-call audio; speakerphone may let the microphone pick up both sides. Do not record anyone without their clear consent.</p>
      </div>
    </section>
  );
}
