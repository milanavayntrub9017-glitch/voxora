import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import {
  AudioWaveform, Download, FileAudio, FileVideo, LoaderCircle,
  ShieldCheck, Sparkles, Upload, Volume2
} from "lucide-react";
import "./voice-studio.css";

export default function VoiceStudio() {
  const [video, setVideo] = useState<File | null>(null);
  const [transcript, setTranscript] = useState("");
  const [consent, setConsent] = useState(false);
  const [creating, setCreating] = useState(false);
  const [profileUrl, setProfileUrl] = useState("");
  const [profileError, setProfileError] = useState("");

  const [profileFile, setProfileFile] = useState<File | null>(null);
  const [speechText, setSpeechText] = useState("");
  const [speed, setSpeed] = useState(1);
  const [generating, setGenerating] = useState(false);
  const [audioUrl, setAudioUrl] = useState("");
  const [speechError, setSpeechError] = useState("");

  useEffect(() => () => {
    if (profileUrl) URL.revokeObjectURL(profileUrl);
  }, [profileUrl]);

  useEffect(() => () => {
    if (audioUrl) URL.revokeObjectURL(audioUrl);
  }, [audioUrl]);

  async function createProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!video || !transcript.trim() || !consent || creating) return;
    setCreating(true);
    setProfileError("");
    if (profileUrl) URL.revokeObjectURL(profileUrl);
    setProfileUrl("");
    try {
      const form = new FormData();
      form.append("video", video, video.name);
      form.append("transcript", transcript.trim());
      form.append("consent", "true");
      const response = await fetch("/api/voice-profile", { method: "POST", body: form });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "VOXORA could not create the voice profile.");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("The voice profile download was empty. Please try again.");
      setProfileUrl(URL.createObjectURL(blob));
    } catch (error) {
      setProfileError(error instanceof Error ? error.message : "Voice profile creation failed. Please try again.");
    } finally {
      setCreating(false);
    }
  }

  async function generateSpeech(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!profileFile || !speechText.trim() || generating) return;
    setGenerating(true);
    setSpeechError("");
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    setAudioUrl("");
    try {
      const form = new FormData();
      form.append("profile", profileFile, profileFile.name);
      form.append("text", speechText.trim());
      form.append("speed", String(speed));
      const response = await fetch("/api/generate-speech", { method: "POST", body: form });
      if (!response.ok) {
        const data = await response.json().catch(() => ({})) as { error?: string };
        throw new Error(data.error || "VOXORA could not generate speech.");
      }
      const blob = await response.blob();
      if (!blob.size) throw new Error("The generated audio was empty. Please try again.");
      setAudioUrl(URL.createObjectURL(blob));
    } catch (error) {
      setSpeechError(error instanceof Error ? error.message : "Speech generation failed. Please try again.");
    } finally {
      setGenerating(false);
    }
  }

  return (
    <section className="voice-studio section-wrap" id="voice-studio">
      <div className="voice-studio-heading">
        <span className="eyebrow">YOUR VOICE, YOUR CONTROL</span>
        <h2>VOXORA <span>Voice Studio</span></h2>
        <p>Create a reusable voice profile with permission, then use it to generate speech with F5-TTS.</p>
      </div>

      <div className="voice-studio-grid">
        <article className="voice-studio-card">
          <div className="voice-studio-card-heading">
            <span className="voice-studio-icon"><FileVideo size={19} /></span>
            <div><span>STEP 01</span><h3>Create Voice Profile</h3></div>
          </div>
          <p className="voice-studio-description">Upload a short video with 3–12 seconds of clear speech. Enter the exact words spoken.</p>
          <form onSubmit={createProfile}>
            <label className="voice-studio-label">Reference video
              <span className="voice-studio-file">
                <Upload size={17} />
                <span>{video ? video.name : "Choose a video from your device"}</span>
                <input type="file" accept="video/*" onChange={(event) => setVideo(event.target.files?.[0] || null)} />
              </span>
            </label>
            <label className="voice-studio-label">Exact reference transcript
              <textarea value={transcript} onChange={(event) => setTranscript(event.target.value)} rows={3} maxLength={3000} placeholder="Type exactly what the speaker says in the video…" />
            </label>
            <label className="voice-studio-consent">
              <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
              <span>I am the speaker or have the speaker’s explicit permission to create and use this voice profile.</span>
            </label>
            <button className="voice-studio-button" type="submit" disabled={!video || !transcript.trim() || !consent || creating}>
              {creating ? <><LoaderCircle className="voice-studio-spin" size={16} /> Creating profile…</> : <><Sparkles size={16} /> Create Voice Profile</>}
            </button>
          </form>
          {profileError && <p className="voice-studio-error" role="alert">{profileError}</p>}
          {profileUrl && <div className="voice-studio-success">
            <ShieldCheck size={17} />
            <div><strong>Your voice profile is ready.</strong><a href={profileUrl} download="voxora-voice-profile.zip"><Download size={15} /> Download profile ZIP</a></div>
          </div>}
        </article>

        <article className="voice-studio-card">
          <div className="voice-studio-card-heading">
            <span className="voice-studio-icon"><FileAudio size={19} /></span>
            <div><span>STEP 02</span><h3>Generate Speech</h3></div>
          </div>
          <p className="voice-studio-description">Select the ZIP profile you downloaded, type what you want spoken, and generate audio.</p>
          <form onSubmit={generateSpeech}>
            <label className="voice-studio-label">Your voice profile (.zip)
              <span className="voice-studio-file">
                <Upload size={17} />
                <span>{profileFile ? profileFile.name : "Choose a saved profile ZIP"}</span>
                <input type="file" accept=".zip,application/zip,application/x-zip-compressed" onChange={(event) => setProfileFile(event.target.files?.[0] || null)} />
              </span>
            </label>
            <label className="voice-studio-label">Text to speak
              <textarea value={speechText} onChange={(event) => setSpeechText(event.target.value)} rows={4} maxLength={3000} placeholder="Write the words you want your selected voice profile to speak…" />
            </label>
            <label className="voice-studio-label voice-studio-speed">Speech speed <strong>{speed.toFixed(2)}×</strong>
              <input type="range" min="0.75" max="1.25" step="0.05" value={speed} onChange={(event) => setSpeed(Number(event.target.value))} />
              <span className="voice-studio-range"><span>Slower</span><span>Faster</span></span>
            </label>
            <button className="voice-studio-button" type="submit" disabled={!profileFile || !speechText.trim() || generating}>
              {generating ? <><LoaderCircle className="voice-studio-spin" size={16} /> Generating speech…</> : <><AudioWaveform size={16} /> Generate Speech</>}
            </button>
          </form>
          {speechError && <p className="voice-studio-error" role="alert">{speechError}</p>}
          {audioUrl && <div className="voice-studio-audio">
            <div><Volume2 size={17} /><strong>Your generated speech</strong></div>
            <audio controls src={audioUrl}>Your browser does not support audio playback.</audio>
            <a href={audioUrl} download="voxora-generated-speech.wav"><Download size={15} /> Download audio</a>
          </div>}
        </article>
      </div>

      <div className="voice-studio-privacy">
        <ShieldCheck size={17} />
        <p>Your video and profile are sent to the F5-TTS Space for processing. VOXORA does not save them to its own database. Keep your downloaded ZIP safe; you will need to select it again when generating speech. Only create profiles for voices you own or have explicit permission to use.</p>
      </div>
      <p className="voice-studio-license">F5-TTS pretrained weights are subject to CC-BY-NC terms. This deployment must remain non-commercial unless you obtain the appropriate separate licence. Hugging Face free Space availability and usage limits may apply.</p>
    </section>
  );
}
