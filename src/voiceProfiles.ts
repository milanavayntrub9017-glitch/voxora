export type SavedVoiceProfile = { id: string; name: string; updatedAt: number };

const DB_NAME = "voxora-voice-profiles";
const STORE_NAME = "samples";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME, { keyPath: "id" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error("Could not open voice profile storage."));
  });
}

export async function listVoiceProfiles(): Promise<SavedVoiceProfile[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).getAll();
    request.onsuccess = () => {
      db.close();
      resolve((request.result as Array<{ id: string; name: string; updatedAt: number }>).map(({ id, name, updatedAt }) => ({ id, name, updatedAt })).sort((a, b) => b.updatedAt - a.updatedAt));
    };
    request.onerror = () => { db.close(); reject(request.error); };
  });
}

export async function saveVoiceProfile(id: string, name: string, file: File): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).put({ id, name: name.trim(), blob: file, fileName: file.name, fileType: file.type, updatedAt: Date.now() });
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
    transaction.onabort = () => { db.close(); reject(transaction.error); };
  });
}

export async function loadVoiceProfile(id: string): Promise<File | null> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction(STORE_NAME, "readonly").objectStore(STORE_NAME).get(id);
    request.onsuccess = () => {
      db.close();
      const value = request.result as { blob?: Blob; fileName?: string; fileType?: string } | undefined;
      resolve(value?.blob ? new File([value.blob], value.fileName || "voice-sample.wav", { type: value.fileType || value.blob.type || "audio/wav" }) : null);
    };
    request.onerror = () => { db.close(); reject(request.error); };
  });
}

export async function deleteVoiceProfile(id: string): Promise<void> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(STORE_NAME, "readwrite");
    transaction.objectStore(STORE_NAME).delete(id);
    transaction.oncomplete = () => { db.close(); resolve(); };
    transaction.onerror = () => { db.close(); reject(transaction.error); };
  });
}
