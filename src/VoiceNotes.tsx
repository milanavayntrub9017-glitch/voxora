import { useEffect, useRef, useState } from "react";
import { Download, Headphones, LoaderCircle, Mic2, Save, Trash2, Volume2 } from "lucide-react";
import { generateZonosSpeech } from "./zonos";
import { listVoiceProfiles, loadVoiceProfile, type SavedVoiceProfile } from "./voiceProfiles";
import { deleteVoiceNote, listVoiceNotes, saveVoiceNote, type SavedVoiceNote } from "./voiceNotes";

function SavedVoiceNoteRow({ note, onDelete }: { note: SavedVoiceNote; onDelete: (id: string) => void }) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const nextUrl = URL.createObjectURL(note.blob);
    setUrl(nextUrl);
    return () => URL.revokeObjectURL(nextUrl);
  }, [note.blob]);
  return (
    <div className="voxora-voice-note-item">
      <div><strong>{note.profileName}</strong><p>{note.text}</p><small>{new Date(note.createdAt).toLocaleString()}</small></div>
      {url && <audio controls src={url}>Audio playback is not supported by this browser.</audio>}
      <div className="voxora-voice-note-item-actions">
        {url && <a href={url} download={"voxora-voice-note-" + note.createdAt + ".wav"}><Download size={14} /> Download</a>}
        <button type="button" onClick={() => onDelete(note.id)} aria-label="Delete saved voice note"><Trash2 size={14} /> Delete</button>
      </div>
    </div>
  );
}

export default function VoiceNotes() {
  const [profiles, setProfiles] = useState<SavedVoiceProfile[]>([]);
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [text, setText] = useState("");
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState("");
  const [notice, setNotice] = useState("");
  const [audio, setAudio] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState("");
  const [notes, setNotes] = useState<SavedVoiceNote[]>([]);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    void Promise.all([listVoiceProfiles(), listVoiceNotes()]).then(([savedProfiles, savedNotes]) => {
      setProfiles(savedProfiles);
      setNotes(savedNotes);
      if (savedProfiles.length) setSelectedProfileId(savedProfiles[0].id);
    }).catch(() => setNotice("Could not load saved voice profiles or voice notes on this device."));
  }, []);

  useEffect(() => {
    if (!audio) {
      setAudioUrl("");
      return;
    }
    const url = URL.createObjectURL(audio);
    setAudioUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [audio]);

  async function generateNote() {
    if (!text.trim() || !selectedProfileId || !consent || busy) return;
    setBusy(true);
    setAudio(null);
    setProgress("Opening your saved voice profile…");
    setNotice("");
    try {
      const reference = await loadVoiceProfile(selectedProfileId);
      if (!reference) throw new Error("That saved voice profile could not be found. Save it again from the AI call setup.");
      const generated = await generateZonosSpeech(text.trim(), reference, setProgress);
      if (!generated.size) throw new Error("ZONOS returned an empty voice note. Please try again.");
      setAudio(generated);
      setNotice("Your voice note is ready. Preview it, then save it on this device or download it.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "VOXORA could not generate this voice note.");
    } finally {
      setBusy(false);
      setProgress("");
    }
  }

  async function saveCurrentNote() {
    if (!audio || !text.trim() || busy) return;
    setBusy(true);
    try {
      const profileName = profiles.find((item) => item.id === selectedProfileId)?.name || "Saved voice";
      await saveVoiceNote({
        id: "note-" + Date.now(),
        text: text.trim(),
        profileName,
        createdAt: Date.now(),
        blob: audio
      });
      setNotes(await listVoiceNotes());
      setNotice("Voice note saved privately on this device.");
    } catch {
      setNotice("Could not save this note. Check available device storage.");
    } finally {
      setBusy(false);
    }
  }

  async function removeNote(id: string) {
    try {
      await deleteVoiceNote(id);
      setNotes(await listVoiceNotes());
      setNotice("Voice note deleted from this device.");
    } catch {
      setNotice("Could not delete that voice note.");
    }
  }

  return (
    <section className="voxora-voice-notes" id="voice-notes">
      <div className="voxora-voice-notes-heading">
        <span className="eyebrow">VOXORA · VOICE NOTES</span>
        <h2>Your words.<br /><span>Your chosen voice.</span></h2>
        <p>Write a message and turn it into a voice note with one of your saved, permission-based ZONOS voice profiles.</p>
      </div>
      <div className="voxora-voice-notes-panel">
        <label>Choose a saved voice profile
          <select value={selectedProfileId} onChange={(event) => setSelectedProfileId(event.target.value)} disabled={busy || profiles.length === 0}>
            {profiles.length ? profiles.map((item) => <option key={item.id} value={item.id}>{item.name}</option>) : <option value="">No saved voice profiles yet</option>}
          </select>
        </label>
        {!profiles.length && <p className="voxora-voice-notes-hint">Save a ZONOS voice profile in the AI call setup first. Your existing saved profiles will appear here.</p>}
        <label>Message to speak
          <textarea value={text} onChange={(event) => setText(event.target.value)} maxLength={1200} rows={5} placeholder="Write the message you want VOXORA to say…" disabled={busy} />
        </label>
        <div className="voxora-voice-notes-count">{text.length}/1,200 characters</div>
        <label className="voxora-voice-notes-consent">
          <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} disabled={busy} />
          <span>I have permission to generate this voice note using the selected person's voice.</span>
        </label>
        <button className="voxora-voice-notes-generate" type="button" onClick={() => void generateNote()} disabled={busy || !profiles.length || !selectedProfileId || !text.trim() || !consent}>
          {busy ? <LoaderCircle className="ai-call-spin" size={17} /> : <Mic2 size={17} />}
          {busy ? "Generating voice note…" : "Generate voice note"}
        </button>
        {progress && <p className="voxora-voice-notes-status">{progress}</p>}
        {audioUrl && <div className="voxora-voice-notes-preview">
          <strong><Volume2 size={16} /> Preview your voice note</strong>
          <audio ref={audioRef} controls src={audioUrl}>Audio playback is not supported by this browser.</audio>
          <div className="voxora-voice-notes-actions">
            <button type="button" onClick={() => void saveCurrentNote()} disabled={busy}><Save size={15} /> Save on this device</button>
            <a href={audioUrl} download={"voxora-voice-note.wav"}><Download size={15} /> Download audio</a>
          </div>
        </div>}
        {notice && <p className="voxora-voice-notes-status" role="status">{notice}</p>}
        <div className="voxora-voice-notes-library">
          <div className="voxora-voice-notes-library-heading"><strong>SAVED VOICE NOTES</strong><span>{notes.length} saved on this device</span></div>
          {notes.length ? notes.map((note) => <SavedVoiceNoteRow key={note.id} note={note} onDelete={(id) => void removeNote(id)} />) : <p className="voxora-voice-notes-hint">Your saved voice notes will appear here.</p>}
        </div>
        <p className="voxora-voice-notes-footnote"><Headphones size={14} /> ZONOS generates the audio locally in your browser using its model files. Voice notes are stored in this browser on this device; they are not uploaded to a VOXORA server.</p>
      </div>
    </section>
  );
}
