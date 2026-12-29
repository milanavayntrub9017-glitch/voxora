import { useEffect, useMemo, useState } from "react";
import { ImagePlus, Save, Trash2, Users, Phone, ShieldCheck, X } from "lucide-react";

type CallSetup = {
  id: string;
  title: string;
  yourName: string;
  aboutYou: string;
  callerName: string;
  aboutCaller: string;
  dynamics: string;
  customDynamics: string;
  topic: string;
  language: string;
  opening: string;
  updatedAt: number;
};

const STORAGE_KEY = "voxora-call-setups";

const emptySetup = (): CallSetup => ({
  id: "",
  title: "",
  yourName: "",
  aboutYou: "",
  callerName: "",
  aboutCaller: "",
  dynamics: "Friendship",
  customDynamics: "",
  topic: "",
  language: "English",
  opening: "Natural and friendly",
  updatedAt: Date.now()
});

export default function CallWorkspace() {
  const [setup, setSetup] = useState<CallSetup>(emptySetup);
  const [saved, setSaved] = useState<CallSetup[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
    } catch { return []; }
  });
  const [images, setImages] = useState<Array<{ name: string; url: string; size: number }>>([]);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    return () => images.forEach((image) => URL.revokeObjectURL(image.url));
  }, [images]);

  const dynamicsText = useMemo(() =>
    setup.dynamics === "Custom" ? setup.customDynamics : setup.dynamics,
    [setup.dynamics, setup.customDynamics]
  );

  function update<K extends keyof CallSetup>(key: K, value: CallSetup[K]) {
    setSetup((current) => ({ ...current, [key]: value }));
  }

  function addImages(files: FileList | null) {
    if (!files) return;
    const next = Array.from(files);
    if (next.some((file) => !file.type.startsWith("image/"))) {
      setNotice("Please choose image files only.");
      return;
    }
    if (next.some((file) => file.size > 5 * 1024 * 1024)) {
      setNotice("Each screenshot must be 5 MB or smaller.");
      return;
    }
    const accepted = next.slice(0, Math.max(0, 5 - images.length));
    setImages((current) => [...current, ...accepted.map((file) => ({
      name: file.name,
      url: URL.createObjectURL(file),
      size: file.size
    }))]);
    setNotice("Screenshots are previewed on this device. Image understanding will be connected in a later build.");
  }

  function saveSetup() {
    if (!setup.callerName.trim() || !setup.topic.trim()) {
      setNotice("Add the caller's name and today's topic before saving.");
      return;
    }
    const item = { ...setup, id: setup.id || `call-${Date.now()}`, updatedAt: Date.now() };
    const next = [item, ...saved.filter((entry) => entry.id !== item.id)].slice(0, 20);
    setSaved(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      setSetup(item);
      setNotice("Call context saved on this device.");
    } catch {
      setNotice("This device could not save the setup. Try shorter notes or remove older saved setups.");
    }
  }

  function openSetup(item: CallSetup) {
    setSetup(item);
    setImages([]);
    setNotice("Saved call context opened. Add today's new details before continuing.");
  }

  function deleteSetup(id: string) {
    const next = saved.filter((entry) => entry.id !== id);
    setSaved(next);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    if (setup.id === id) setSetup(emptySetup());
    setNotice("Saved call context deleted from this device.");
  }

  function clearSetup() {
    setSetup(emptySetup());
    setImages([]);
    setNotice("Started a fresh call setup.");
  }

  return (
    <section className="call-workspace section-wrap" id="call-workspace">
      <div className="call-workspace-heading">
        <span className="eyebrow">VOXORA CALL WORKSPACE · FIRST BUILD</span>
        <h2>Prepare once.<br /><span>Continue naturally.</span></h2>
        <p>Keep your details, the other person's context and today's topic together. Reuse the setup when you speak again.</p>
      </div>

      <div className="call-workspace-grid">
        <div className="call-setup-card">
          <div className="call-card-heading">
            <div><span className="call-step">01 · CALL CONTEXT</span><h3>Prepare this conversation</h3></div>
            <button type="button" className="call-quiet-button" onClick={clearSetup}>New setup</button>
          </div>

          <label className="call-field">Call title
            <input value={setup.title} onChange={(e) => update("title", e.target.value)} placeholder="e.g. Catch-up with Ella" maxLength={80} />
          </label>

          <div className="call-two-columns">
            <label className="call-field">Your name
              <input value={setup.yourName} onChange={(e) => update("yourName", e.target.value)} placeholder="Your name" maxLength={80} />
            </label>
            <label className="call-field">Person you're speaking with
              <input value={setup.callerName} onChange={(e) => update("callerName", e.target.value)} placeholder="Their name" maxLength={80} />
            </label>
          </div>

          <div className="call-two-columns">
            <label className="call-field">About you
              <textarea value={setup.aboutYou} onChange={(e) => update("aboutYou", e.target.value)} placeholder="Useful background, your preferences, what matters to you…" maxLength={1200} rows={4} />
            </label>
            <label className="call-field">About them
              <textarea value={setup.aboutCaller} onChange={(e) => update("aboutCaller", e.target.value)} placeholder="What you know about this person, their interests and relevant history…" maxLength={1200} rows={4} />
            </label>
          </div>

          <label className="call-field">Conversation dynamics
            <select value={setup.dynamics} onChange={(e) => update("dynamics", e.target.value)}>
              <option>Friendship</option><option>Romantic</option><option>Business</option><option>Family</option><option>Professional</option><option>Custom</option>
            </select>
          </label>
          {setup.dynamics === "Custom" && <label className="call-field">Describe the dynamics
            <textarea value={setup.customDynamics} onChange={(e) => update("customDynamics", e.target.value)} placeholder="Describe the relationship, tone, boundaries and how you want the conversation to flow…" maxLength={1200} rows={3} />
          </label>}

          <label className="call-field">What is today's conversation about?
            <textarea value={setup.topic} onChange={(e) => update("topic", e.target.value)} placeholder="Tell VOXORA what you and this person are discussing, what has happened so far and what outcome you want…" maxLength={2400} rows={5} />
          </label>

          <div className="call-two-columns">
            <label className="call-field">Conversation language
              <select value={setup.language} onChange={(e) => update("language", e.target.value)}>
                <option>English</option><option>Nigerian Pidgin</option><option>Igbo</option><option>Yoruba</option><option>Hausa</option><option>French</option><option>Spanish</option>
              </select>
            </label>
            <label className="call-field">Call opening
              <select value={setup.opening} onChange={(e) => update("opening", e.target.value)}>
                <option>Natural and friendly</option><option>Warm and affectionate</option><option>Calm and thoughtful</option><option>Direct and professional</option><option>Let the conversation lead</option>
              </select>
            </label>
          </div>

          <div className="call-upload-area">
            <div className="call-upload-title"><ImagePlus size={18} /><div><strong>Chat screenshots</strong><small>Add up to 5 screenshots (5 MB each)</small></div></div>
            <label className="call-upload-button">Choose screenshots
              <input type="file" accept="image/*" multiple onChange={(e) => addImages(e.target.files)} />
            </label>
            {images.length > 0 && <div className="call-image-previews">
              {images.map((image, index) => <div className="call-image-preview" key={image.url}>
                <img src={image.url} alt={image.name} />
                <button type="button" onClick={() => setImages((current) => current.filter((_, i) => i !== index))} aria-label="Remove screenshot"><X size={14} /></button>
                <small>{image.name}</small>
              </div>)}
            </div>}
            <p className="call-local-note">Screenshots are currently previewed locally only. They are not uploaded or analysed by AI yet.</p>
          </div>

          <button type="button" className="call-save-button" onClick={saveSetup}><Save size={16} /> Save call context</button>
          {notice && <p className="call-notice" role="status">{notice}</p>}
          <p className="call-privacy-note"><ShieldCheck size={15} /> Saved text context stays in this browser on this device. Do not upload private chats without considering the other person's privacy.</p>
        </div>

        <aside className="call-sidebar">
          <div className="call-next-card">
            <span className="call-step">02 · NEXT STAGE</span>
            <div className="call-next-icon"><Phone size={22} /></div>
            <h3>Live AI calling</h3>
            <p>The calling engine is not connected yet. This setup is the foundation for live transcripts, AI responses, voice selection and call controls.</p>
            <span className="call-status-pill">In development</span>
          </div>
          <div className="call-saved-card">
            <div className="call-card-heading"><div><span className="call-step">YOUR SPACE</span><h3>Saved callers & threads</h3></div><Users size={19} /></div>
            {saved.length === 0 ? <p className="call-empty">Your saved call contexts will appear here.</p> : saved.map((item) => (
              <div className="call-saved-item" key={item.id}>
                <button type="button" onClick={() => openSetup(item)}>
                  <strong>{item.title || item.callerName}</strong>
                  <small>{item.callerName} · {new Date(item.updatedAt).toLocaleDateString()}</small>
                </button>
                <button type="button" className="call-delete-button" onClick={() => deleteSetup(item.id)} aria-label="Delete saved call"><Trash2 size={14} /></button>
              </div>
            ))}
            <small className="call-local-note">Up to 20 setups · saved on this device</small>
          </div>
          <div className="call-next-card call-safety-card">
            <ShieldCheck size={19} />
            <p>Voice cloning will only be available for voices you own or have explicit permission to clone. AI-generated speech must not be used to secretly impersonate someone.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}
