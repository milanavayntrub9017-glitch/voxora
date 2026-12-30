import { useState } from "react";
import { createWorker } from "tesseract.js";
import { ImagePlus, Save, Trash2, Users, Phone, ShieldCheck, X, Sparkles, LoaderCircle } from "lucide-react";

type CallSetup = {
  id: string;
  title: string;
  yourName: string;
  aboutYou: string;
  workAndPublicInfo: string;
  callerName: string;
  aboutCaller: string;
  dynamics: string;
  customDynamics: string;
  topic: string;
  briefing?: string;
  personalityStyle?: string;
  speakingStyle?: string;
  callerProfileId?: string;
  language: string;
  opening: string;
  updatedAt: number;
};

type Screenshot = { name: string; url: string; size: number; file: File };
type CallerProfile = { id: string; callerName: string; aboutCaller: string; dynamics: string; customDynamics: string; language: string; opening: string; updatedAt: number };
const STORAGE_KEY = "voxora-call-setups";
const CALLER_PROFILE_KEY = "voxora-caller-profiles";
const PERSONAL_PROFILE_KEY = "voxora-personal-profile";

function readPersonalProfile(): Pick<CallSetup, "yourName" | "aboutYou" | "workAndPublicInfo" | "personalityStyle" | "speakingStyle"> {
  try {
    const value = JSON.parse(localStorage.getItem(PERSONAL_PROFILE_KEY) || "{}") as Record<string, unknown>;
    return {
      yourName: typeof value.yourName === "string" ? value.yourName : "",
      aboutYou: typeof value.aboutYou === "string" ? value.aboutYou : "",
      workAndPublicInfo: typeof value.workAndPublicInfo === "string" ? value.workAndPublicInfo : "",
      personalityStyle: typeof value.personalityStyle === "string" ? value.personalityStyle : "Natural and authentic",
      speakingStyle: typeof value.speakingStyle === "string" ? value.speakingStyle : ""
    };
  } catch {
    return { yourName: "", aboutYou: "", workAndPublicInfo: "", personalityStyle: "Natural and authentic", speakingStyle: "" };
  }
}

const emptySetup = (): CallSetup => ({
  id: "", title: "", ...readPersonalProfile(), callerName: "", aboutCaller: "",
  dynamics: "Friendship", customDynamics: "", topic: "", language: "English",
  opening: "Natural and friendly", updatedAt: Date.now()
});



export default function CallWorkspace() {
  const [setup, setSetup] = useState<CallSetup>(emptySetup);
  const [saved, setSaved] = useState<CallSetup[]>(() => {
    try {
      const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || "[]");
      return Array.isArray(parsed) ? parsed.slice(0, 20) : [];
    } catch { return []; }
  });
  const [callerProfiles, setCallerProfiles] = useState<CallerProfile[]>(() => {
    try { const value = JSON.parse(localStorage.getItem(CALLER_PROFILE_KEY) || "[]"); return Array.isArray(value) ? value.slice(0, 30) : []; } catch { return []; }
  });
  const [selectedCallerProfileId, setSelectedCallerProfileId] = useState("");
  const [images, setImages] = useState<Screenshot[]>([]);
  const [notice, setNotice] = useState("");
  const [analysis, setAnalysis] = useState("");
  const [analyzing, setAnalyzing] = useState(false);

  function update<K extends keyof CallSetup>(key: K, value: CallSetup[K]) {
    setSetup((current) => ({ ...current, [key]: value }));
    if (["yourName", "aboutYou", "workAndPublicInfo", "personalityStyle", "speakingStyle"].includes(String(key))) {
      try {
        localStorage.setItem(PERSONAL_PROFILE_KEY, JSON.stringify({ ...readPersonalProfile(), [key]: value }));
      } catch { /* local profile storage is optional */ }
    }
  }

  function saveCallerProfile() {
    if (!setup.callerName.trim()) { setNotice("Enter the caller's name before saving their profile."); return; }
    const id = selectedCallerProfileId || "caller-" + Date.now();
    const profile: CallerProfile = { id, callerName: setup.callerName.trim(), aboutCaller: setup.aboutCaller, dynamics: setup.dynamics, customDynamics: setup.customDynamics, language: setup.language, opening: setup.opening, updatedAt: Date.now() };
    const next = [profile, ...callerProfiles.filter((item) => item.id !== id)].slice(0, 30);
    try {
      localStorage.setItem(CALLER_PROFILE_KEY, JSON.stringify(next));
      localStorage.setItem("voxora-active-call-context", JSON.stringify({
        callerProfileId: id, callerName: profile.callerName, yourName: setup.yourName, aboutYou: setup.aboutYou, workAndPublicInfo: setup.workAndPublicInfo, aboutCaller: profile.aboutCaller,
        dynamics: profile.dynamics === "Custom" ? profile.customDynamics : profile.dynamics,
        language: profile.language, opening: profile.opening,
        personalityStyle: setup.personalityStyle || "Natural and authentic", speakingStyle: setup.speakingStyle || "", updatedAt: Date.now()
      }));
      window.dispatchEvent(new Event("voxora-call-context-updated"));
      setCallerProfiles(next); setSelectedCallerProfileId(id);
      setNotice("Caller profile saved on this device. Previous sessions with this caller can now be remembered.");
    }
    catch { setNotice("Could not save this caller profile. Try shorter notes or clear some browser storage."); }
  }

  function loadCallerProfile(id: string) {
    setSelectedCallerProfileId(id);
    const profile = callerProfiles.find((item) => item.id === id);
    if (!profile) return;
    setSetup((current) => ({ ...current, callerName: profile.callerName, aboutCaller: profile.aboutCaller, dynamics: profile.dynamics, customDynamics: profile.customDynamics, language: profile.language, opening: profile.opening, title: current.title || "Conversation with " + profile.callerName }));
    try {
      localStorage.setItem("voxora-active-call-context", JSON.stringify({
        callerProfileId: id, callerName: profile.callerName, yourName: setup.yourName, aboutYou: setup.aboutYou, workAndPublicInfo: setup.workAndPublicInfo, aboutCaller: profile.aboutCaller,
        dynamics: profile.dynamics === "Custom" ? profile.customDynamics : profile.dynamics,
        language: profile.language, opening: profile.opening,
        personalityStyle: setup.personalityStyle || "Natural and authentic", speakingStyle: setup.speakingStyle || "", updatedAt: Date.now()
      }));
      window.dispatchEvent(new Event("voxora-call-context-updated"));
    } catch { /* active context is optional */ }
    setAnalysis("");
    setNotice("Caller profile loaded. Add today's topic to prepare this conversation.");
  }

  function deleteCallerProfile(id: string) {
    const next = callerProfiles.filter((item) => item.id !== id);
    try { localStorage.setItem(CALLER_PROFILE_KEY, JSON.stringify(next)); setCallerProfiles(next); if (selectedCallerProfileId === id) setSelectedCallerProfileId(""); setNotice("Caller profile deleted from this device."); }
    catch { setNotice("Could not delete this caller profile."); }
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
      file, name: file.name, url: URL.createObjectURL(file), size: file.size
    }))]);
    setAnalysis("");
    setNotice(accepted.length ? "Screenshots added. Analyse them when you're ready." : "You can add up to 5 screenshots.");
  }

  function removeImage(index: number) {
    const target = images[index];
    if (target) URL.revokeObjectURL(target.url);
    setImages((current) => current.filter((_, i) => i !== index));
    setAnalysis("");
  }

  async function analyseScreenshots() {
    if (!images.length || analyzing) return;
    setAnalyzing(true);
    setAnalysis("");
    setNotice("Preparing screenshots securely in your browser…");
    try {
      setNotice("VOXORA is extracting the message text on your device…");
      const worker = await createWorker("eng");
      const transcripts: Array<{ name: string; text: string }> = [];
      try {
        for (let index = 0; index < images.length; index++) {
          setNotice("Reading screenshot " + (index + 1) + " of " + images.length + " on your device…");
          const result = await worker.recognize(images[index].file);
          transcripts.push({ name: images[index].name, text: result.data.text.trim() });
        }
      } finally {
        await worker.terminate();
      }
      if (!transcripts.some((item) => item.text.length >= 8)) {
        throw new Error("VOXORA could not detect readable text in these screenshots. Try cropping the message bubbles or use iPhone Live Text to copy the messages.");
      }
      setNotice("Text extracted. VOXORA is preparing your call briefing…");
      const response = await fetch("/api/analyze-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          transcripts,
          context: {
            yourName: setup.yourName,
            callerName: setup.callerName,
            aboutYou: setup.aboutYou,
            workAndPublicInfo: setup.workAndPublicInfo,
            aboutCaller: setup.aboutCaller,
            dynamics: setup.dynamics === "Custom" ? setup.customDynamics : setup.dynamics,
            topic: setup.topic,
            language: setup.language,
            opening: setup.opening,
            personalityStyle: setup.personalityStyle || "Natural and authentic",
            speakingStyle: setup.speakingStyle || ""
          }
        })
      });
      const data = await response.json() as { analysis?: string; error?: string; screenshotsRead?: number };
      if (!response.ok || !data.analysis) throw new Error(data.error || "VOXORA could not analyse these screenshots.");
      setAnalysis(data.analysis);
      try {
        localStorage.setItem("voxora-active-call-context", JSON.stringify({
          callerProfileId: selectedCallerProfileId,
          callerName: setup.callerName,
          yourName: setup.yourName,
          aboutYou: setup.aboutYou,
          workAndPublicInfo: setup.workAndPublicInfo,
          aboutCaller: setup.aboutCaller,
          dynamics: setup.dynamics === "Custom" ? setup.customDynamics : setup.dynamics,
          topic: setup.topic,
          language: setup.language,
          opening: setup.opening,
          personalityStyle: setup.personalityStyle || "Natural and authentic",
          speakingStyle: setup.speakingStyle || "",
          briefing: data.analysis,
          updatedAt: Date.now()
        }));
        window.dispatchEvent(new Event("voxora-call-context-updated"));
        setNotice("Analysis complete. This caller's briefing is now connected to VOXORA voice chat.");
      } catch {
        setNotice("Analysis complete, but the caller briefing could not be saved for voice chat. Copy the briefing before leaving this page.");
      }
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to analyse screenshots right now.");
    } finally {
      setAnalyzing(false);
    }
  }

  function saveSetup(): boolean {
    if (!setup.callerName.trim() || !setup.topic.trim()) {
      setNotice("Add the caller's name and today's topic before saving.");
      return false;
    }
    const item = { ...setup, briefing: analysis, callerProfileId: selectedCallerProfileId, id: setup.id || `call-${Date.now()}`, updatedAt: Date.now() };
    const next = [item, ...saved.filter((entry) => entry.id !== item.id)].slice(0, 20);
    setSaved(next);
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      localStorage.setItem("voxora-active-call-context", JSON.stringify({
        callerProfileId: item.callerProfileId || "",
        callerName: item.callerName,
        yourName: item.yourName,
        aboutYou: item.aboutYou,
        workAndPublicInfo: item.workAndPublicInfo || "",
        aboutCaller: item.aboutCaller,
        dynamics: item.dynamics === "Custom" ? item.customDynamics : item.dynamics,
        topic: item.topic,
        language: item.language,
        opening: item.opening,
        personalityStyle: item.personalityStyle || "Natural and authentic",
        speakingStyle: item.speakingStyle || "",
        briefing: item.briefing || "",
        updatedAt: Date.now()
      }));
      window.dispatchEvent(new Event("voxora-call-context-updated"));
      setSetup(item);
      setNotice("Call context saved and connected to VOXORA. Your saved caller profile remains separate.");
      return true;
    } catch {
      setNotice("This device could not save the setup. Try shorter notes or remove older saved setups.");
      return false;
    }
  }

  function saveAndContinueToCall() {
    if (!saveSetup()) return;
    window.setTimeout(() => {
      document.getElementById("ai-call")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, 80);
  }

  function openSetup(item: CallSetup) {
    const restored = { ...item, workAndPublicInfo: item.workAndPublicInfo || "", personalityStyle: item.personalityStyle || "Natural and authentic", speakingStyle: item.speakingStyle || "" };
    setSetup(restored);
    try {
      localStorage.setItem(PERSONAL_PROFILE_KEY, JSON.stringify({
        yourName: restored.yourName || "",
        aboutYou: restored.aboutYou || "",
        workAndPublicInfo: restored.workAndPublicInfo,
        personalityStyle: restored.personalityStyle,
        speakingStyle: restored.speakingStyle
      }));
    } catch { /* personal profile storage is optional */ }
    setSelectedCallerProfileId(item.callerProfileId || "");
    setImages([]);
    setAnalysis(item.briefing || "");
    try {
      localStorage.setItem("voxora-active-call-context", JSON.stringify({
        callerProfileId: item.callerProfileId || "",
        callerName: item.callerName,
        yourName: item.yourName,
        aboutYou: item.aboutYou,
        workAndPublicInfo: item.workAndPublicInfo || "",
        aboutCaller: item.aboutCaller,
        dynamics: item.dynamics === "Custom" ? item.customDynamics : item.dynamics,
        topic: item.topic,
        language: item.language,
        opening: item.opening,
        personalityStyle: item.personalityStyle || "Natural and authentic",
        speakingStyle: item.speakingStyle || "",
        briefing: item.briefing || "",
        updatedAt: Date.now()
      }));
      window.dispatchEvent(new Event("voxora-call-context-updated"));
      setNotice("Saved call context loaded and connected to VOXORA.");
    } catch {
      setNotice("Saved call context opened, but could not be connected to the voice session.");
    }
  }

  function deleteSetup(id: string) {
    const next = saved.filter((entry) => entry.id !== id);
    setSaved(next);
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch { /* storage may be unavailable */ }
    if (setup.id === id) setSetup(emptySetup());
    setNotice("Saved call context deleted from this device.");
  }

  function clearSetup() {
    images.forEach((image) => URL.revokeObjectURL(image.url));
    setSetup(emptySetup());
    setImages([]);
    setAnalysis("");
    setNotice("Started a fresh call setup.");
  }

  return (
    <section className="call-workspace section-wrap" id="call-workspace">
      <div className="call-workspace-heading">
        <span className="eyebrow">VOXORA CALL WORKSPACE · PHASE 2</span>
        <h2>Prepare once.<br /><span>Continue naturally.</span></h2>
        <p>Give VOXORA the background, the relationship and the chat history. Get a clearer picture before the conversation begins.</p>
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
              <textarea value={setup.aboutYou} onChange={(e) => update("aboutYou", e.target.value)} placeholder="Your background, interests, values and personal details you want your AI representative to know…" maxLength={1600} rows={4} />
            </label>
            <label className="call-field">About them
              <textarea value={setup.aboutCaller} onChange={(e) => update("aboutCaller", e.target.value)} placeholder="What you know about this person, their interests and relevant history…" maxLength={1200} rows={4} />
            </label>
          </div>

          <label className="call-field">Your work, projects & public information
            <textarea value={setup.workAndPublicInfo} onChange={(e) => update("workAndPublicInfo", e.target.value)} placeholder="What you do for a living, your business or projects, public website/social links, and facts you want VOXORA to know. Only include information you are comfortable sharing during calls…" maxLength={2200} rows={4} />
          </label>
          <small className="call-local-note">Your personal profile is saved on this device and reused in new call setups. VOXORA treats these details as information you supplied, not facts it discovered online.</small>

          <label className="call-field">Conversation dynamics
            <select value={setup.dynamics} onChange={(e) => update("dynamics", e.target.value)}>
              <option>Friendship</option><option>Romantic</option><option>Business</option><option>Family</option><option>Professional</option><option>Custom</option>
            </select>
          </label>
          {setup.dynamics === "Custom" && <label className="call-field">Describe the dynamics
            <textarea value={setup.customDynamics} onChange={(e) => update("customDynamics", e.target.value)} placeholder="Describe the relationship, tone, boundaries and how you want the conversation to flow…" maxLength={1200} rows={3} />
          </label>}

          <div className="call-personality-tools">
            <div className="call-card-heading"><div><span className="call-step">YOUR VOICE & PERSONALITY</span><h3>How should VOXORA express you?</h3></div><Sparkles size={18} /></div>
            <label className="call-field">Personality
              <select value={setup.personalityStyle || "Natural and authentic"} onChange={(e) => update("personalityStyle", e.target.value)}>
                <option>Natural and authentic</option><option>Warm and expressive</option><option>Playful and witty</option><option>Calm and thoughtful</option><option>Confident and direct</option><option>Professional and polished</option>
              </select>
            </label>
            <label className="call-field">Your speaking habits and preferences
              <textarea value={setup.speakingStyle || ""} onChange={(e) => update("speakingStyle", e.target.value)} placeholder="For example: I speak casually, keep replies short, use humour naturally, avoid big grammar, and sometimes use Nigerian Pidgin." maxLength={1200} rows={4} />
            </label>
            <small className="call-local-note">These preferences guide VOXORA's wording and tone. They are saved in your personal profile on this device; they do not change your voice clone.</small>
          </div>

          <div className="call-caller-profile-tools">
            <label className="call-field">Reusable caller profiles
              <select value={selectedCallerProfileId} onChange={(event) => loadCallerProfile(event.target.value)}>
                <option value="">Choose a saved caller profile</option>
                {callerProfiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.callerName}</option>)}
              </select>
            </label>
            <div className="call-caller-profile-actions">
              <button type="button" className="call-save-button" onClick={saveCallerProfile}><Users size={16} /> {selectedCallerProfileId ? "Update caller profile" : "Save caller profile"}</button>
              {selectedCallerProfileId && <button type="button" className="call-quiet-button" onClick={() => deleteCallerProfile(selectedCallerProfileId)}><Trash2 size={14} /> Delete profile</button>}
            </div>
            <small className="call-local-note">Stores their name, relationship, background and preferred conversation style privately in this browser. Today's topic stays separate.</small>
          </div>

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
              <input type="file" accept="image/*" multiple onChange={(e) => { addImages(e.target.files); e.currentTarget.value = ""; }} />
            </label>
            {images.length > 0 && <div className="call-image-previews">
              {images.map((image, index) => <div className="call-image-preview" key={image.url}>
                <img src={image.url} alt={image.name} />
                <button type="button" onClick={() => removeImage(index)} aria-label="Remove screenshot"><X size={14} /></button>
                <small>{image.name}</small>
              </div>)}
            </div>}
            <p className="call-local-note">Screenshot text is extracted on your device. Only the extracted text is sent to VOXORA's AI service to prepare the briefing; the screenshot images are not uploaded.</p>
            <button type="button" className="call-save-button" onClick={() => void analyseScreenshots()} disabled={!images.length || analyzing}>
              {analyzing ? <LoaderCircle size={16} className="call-spin" /> : <Sparkles size={16} />}
              {analyzing ? "Analysing screenshots…" : "Understand chat & prepare replies"}
            </button>
          </div>

          {analysis && <div className="call-analysis-result">
            <div className="call-card-heading"><div><span className="call-step">VOXORA INTELLIGENCE</span><h3>Your conversation briefing</h3></div><Sparkles size={18} /></div>
            <div className="call-analysis-text">{analysis}</div>
            <button type="button" className="call-quiet-button" onClick={() => { void navigator.clipboard?.writeText(analysis).then(() => setNotice("Briefing copied." )).catch(() => setNotice("Copy is not available in this browser.")); }}>Copy briefing</button>
          </div>}

          <div className="call-workspace-actions">
            <button type="button" className="call-save-button" onClick={saveSetup}><Save size={16} /> Save call context</button>
            <button type="button" className="call-continue-button" onClick={saveAndContinueToCall}><Phone size={16} /> Save & continue to voice call</button>
          </div>
          {notice && <p className="call-notice" role="status">{notice}</p>}
          <p className="call-privacy-note"><ShieldCheck size={15} /> Saved text context stays in this browser on this device. Only upload chats you have permission to share. AI analysis can misread text, sarcasm or context, so check the result yourself.</p>
        </div>

        <aside className="call-sidebar">
          <div className="call-next-card">
            <span className="call-step">02 · NEXT STAGE</span>
            <div className="call-next-icon"><Phone size={22} /></div>
            <h3>Live AI calling</h3>
            <p>Your caller, topic and screenshot briefing can be carried into the AI voice session below. Choose a saved voice, confirm permission, then start talking.</p>
            <span className="call-status-pill">Voice session available</span>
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
          {callerProfiles.length > 0 && <div className="call-saved-card call-caller-profile-list">
            <div className="call-card-heading"><div><span className="call-step">REUSABLE CONTACTS</span><h3>Caller profiles</h3></div><Users size={19} /></div>
            {callerProfiles.map((profile) => <div className="call-saved-item" key={profile.id}>
              <button type="button" onClick={() => loadCallerProfile(profile.id)}><strong>{profile.callerName}</strong><small>{profile.dynamics === "Custom" ? profile.customDynamics : profile.dynamics}</small></button>
              <button type="button" className="call-delete-button" onClick={() => deleteCallerProfile(profile.id)} aria-label={"Delete " + profile.callerName + " profile"}><Trash2 size={14} /></button>
            </div>)}
            <small className="call-local-note">Up to 30 profiles · stored on this device</small>
          </div>}

          <div className="call-next-card call-safety-card">
            <ShieldCheck size={19} />
            <p>Voice cloning will only be available for voices you own or have explicit permission to clone. AI-generated speech must not be used to secretly impersonate someone.</p>
          </div>
        </aside>
      </div>
    </section>
  );
}
