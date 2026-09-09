const TEXT_EXTENSIONS = new Set([
  "js", "cjs", "mjs", "jsx", "ts", "tsx", "json", "html", "css", "scss", "md", "txt", "xml", "yaml", "yml",
  "py", "rb", "php", "java", "kt", "swift", "go", "rs", "c", "h", "cpp", "hpp", "cs", "sh", "ps1", "sql", "env",
]);
const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", "dist", "out", ".next", "build"]);
const MAX_FILE_SIZE = 2 * 1024 * 1024;
const MAX_FILES = 1000;

export function languageFromPath(path) {
  const extension = path.split(".").pop()?.toLowerCase();
  return ({ js: "javascript", cjs: "javascript", mjs: "javascript", jsx: "javascript", ts: "typescript", tsx: "typescript", json: "json", html: "html", css: "css", scss: "scss", md: "markdown", py: "python", rb: "ruby", php: "php", java: "java", kt: "kotlin", swift: "swift", go: "go", rs: "rust", c: "c", h: "c", cpp: "cpp", hpp: "cpp", cs: "csharp", sh: "shell", ps1: "powershell", sql: "sql", xml: "xml", yaml: "yaml", yml: "yaml" })[extension] || "plaintext";
}

export function isTextFile(file) {
  const extension = file.name.split(".").pop()?.toLowerCase();
  return file.type.startsWith("text/") || TEXT_EXTENSIONS.has(extension) || file.name.startsWith(".");
}

async function readFile(file, path, handle = null) {
  if (!isTextFile(file) || file.size > MAX_FILE_SIZE) return null;
  return { path, content: await file.text(), language: languageFromPath(path), updatedAt: file.lastModified || Date.now(), dirty: false, handle };
}

export async function readDirectory(directoryHandle) {
  const files = [];
  async function walk(handle, prefix = "") {
    for await (const [name, entry] of handle.entries()) {
      if (files.length >= MAX_FILES) return;
      const path = prefix ? `${prefix}/${name}` : name;
      if (entry.kind === "directory") {
        if (!SKIPPED_DIRECTORIES.has(name)) await walk(entry, path);
      } else {
        const loaded = await readFile(await entry.getFile(), path, entry);
        if (loaded) files.push(loaded);
      }
    }
  }
  await walk(directoryHandle);
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readInputFiles(fileList) {
  const files = [];
  for (const file of fileList) {
    if (files.length >= MAX_FILES) break;
    const path = file.webkitRelativePath || file.name;
    const loaded = await readFile(file, path);
    if (loaded) files.push(loaded);
  }
  return files.sort((a, b) => a.path.localeCompare(b.path));
}

export async function readFileHandles(handles) {
  const files = [];
  for (const handle of handles) {
    const loaded = await readFile(await handle.getFile(), handle.name, handle);
    if (loaded) files.push(loaded);
  }
  return files;
}

async function ensureFileHandle(root, path) {
  const parts = path.split("/").filter(Boolean); const name = parts.pop(); let directory = root;
  for (const part of parts) directory = await directory.getDirectoryHandle(part, { create: true });
  return directory.getFileHandle(name, { create: true });
}

export async function writeFile(file, directoryHandle = null) {
  if (!file.handle && directoryHandle) file.handle = await ensureFileHandle(directoryHandle, file.path);
  if (file.handle) {
    const permission = await file.handle.queryPermission?.({ mode: "readwrite" });
    if (permission !== "granted") {
      const requested = await file.handle.requestPermission?.({ mode: "readwrite" });
      if (requested !== "granted") throw new Error("لم يمنح المتصفح إذن الكتابة إلى الملف.");
    }
    const writable = await file.handle.createWritable();
    await writable.write(file.content);
    await writable.close();
    return "direct";
  }
  const blob = new Blob([file.content], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = file.path.split("/").pop();
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  return "download";
}
