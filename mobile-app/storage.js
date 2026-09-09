const DB_NAME = "satr-mobile";
const DB_VERSION = 1;
const STATE_KEY = "current-workspace";

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function database() {
  const request = indexedDB.open(DB_NAME, DB_VERSION);
  request.onupgradeneeded = () => {
    const db = request.result;
    if (!db.objectStoreNames.contains("state")) db.createObjectStore("state");
  };
  return requestResult(request);
}

export async function loadWorkspace() {
  const db = await database();
  const value = await requestResult(db.transaction("state", "readonly").objectStore("state").get(STATE_KEY));
  db.close();
  return value || null;
}

export async function saveWorkspace(workspace) {
  const db = await database();
  const transaction = db.transaction("state", "readwrite");
  transaction.objectStore("state").put(workspace, STATE_KEY);
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error);
  });
  db.close();
  await mirrorToOPFS(workspace).catch(() => {});
}

async function mirrorToOPFS(workspace) {
  if (!navigator.storage?.getDirectory) return;
  const root = await navigator.storage.getDirectory();
  const satr = await root.getDirectoryHandle("satr-workspace", { create: true });
  for (const file of workspace.files) {
    const parts = file.path.split("/").filter(Boolean);
    const name = parts.pop();
    let directory = satr;
    for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
    const handle = await directory.getFileHandle(name, { create: true });
    const writable = await handle.createWritable();
    await writable.write(file.content);
    await writable.close();
  }
}

export async function clearWorkspace() {
  const db = await database();
  const transaction = db.transaction("state", "readwrite");
  transaction.objectStore("state").delete(STATE_KEY);
  await new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
}
