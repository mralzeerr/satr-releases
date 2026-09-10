const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const EXCLUDED_DIRS = new Set([
  ".git", "node_modules", "dist", "build", ".next", "out", ".cache", ".satr-cache",
  ".dart_tool", "coverage", "pods", "deriveddata", ".gradle", ".idea",
]);
const BINARY_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".ico", ".webp", ".zip", ".rar", ".7z", ".gz",
  ".pdf", ".exe", ".dll", ".node", ".mp3", ".mp4", ".wav", ".woff", ".woff2", ".ttf",
  ".map", ".db", ".sqlite", ".jar", ".class", ".pyc", ".wasm",
]);

function slash(value) { return String(value || "").replace(/\\/g, "/"); }
function hash(value) { return crypto.createHash("sha256").update(value).digest("hex").slice(0, 20); }
function languageOf(file) {
  const ext = path.extname(file).toLowerCase();
  return ({ ".js": "javascript", ".mjs": "javascript", ".cjs": "javascript", ".ts": "typescript", ".tsx": "typescript", ".jsx": "javascript", ".py": "python", ".dart": "dart", ".go": "go", ".rs": "rust", ".java": "java", ".cs": "csharp", ".php": "php", ".rb": "ruby", ".html": "html", ".css": "css", ".json": "json", ".md": "markdown" })[ext] || ext.slice(1) || "text";
}

function globRegex(pattern) {
  let value = slash(pattern.trim()).replace(/^\//, "");
  const directory = value.endsWith("/");
  value = value.replace(/\/$/, "");
  const escaped = value.replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\?/g, "[^/]").replace(/\u0000/g, ".*");
  const prefix = value.includes("/") ? "^" : "(?:^|/)";
  return new RegExp(`${prefix}${escaped}${directory ? "(?:/|$)" : "$"}`, "i");
}

function readIgnoreRules(root) {
  const file = path.join(root, ".gitignore");
  let lines = [];
  try { lines = fs.readFileSync(file, "utf8").split(/\r?\n/); } catch {}
  return lines.map((raw) => raw.trim()).filter((line) => line && !line.startsWith("#")).map((line) => {
    const negate = line.startsWith("!");
    return { negate, regex: globRegex(negate ? line.slice(1) : line) };
  });
}

function ignored(relative, rules) {
  const rel = slash(relative);
  const parts = rel.split("/");
  if (parts.slice(0, -1).some((part) => EXCLUDED_DIRS.has(part.toLowerCase()))) return true;
  const name = parts.at(-1).toLowerCase();
  if (BINARY_EXTENSIONS.has(path.extname(name)) || /(?:^|[._-])(?:bundle|min|generated)(?:[._-]|$)/i.test(name)) return true;
  if (/(?:^|\.)env(?:\.|$)|secret|credential|private[-_]?key/i.test(name)) return true;
  let result = false;
  for (const rule of rules) if (rule.regex.test(rel)) result = !rule.negate;
  return result;
}

function analyze(relative, content, stat, openFiles) {
  const symbolMatches = [...content.matchAll(/\b(?:class|function|interface|type|enum|def|struct|fn)\s+([A-Za-z_$][\w$]*)/g)].map((m) => m[1]);
  const imports = [];
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/(?:from\s+|require\(\s*|import\s*(?:[^"']*?from\s*)?)["']([^"']+)["']/);
    if (match) imports.push(match[1]);
    if (imports.length >= 30) break;
  }
  const symbols = [...new Set(symbolMatches)].slice(0, 60);
  return {
    path: slash(relative), language: languageOf(relative), size: stat.size,
    hash: hash(content), mtimeMs: stat.mtimeMs, symbols, imports: [...new Set(imports)],
    relations: [...new Set(imports.map((item) => slash(item)))],
    open: openFiles.has(slash(relative)), modified: false,
    summary: symbols.length ? `${languageOf(relative)}: ${symbols.slice(0, 8).join(", ")}` : `${languageOf(relative)} file`,
  };
}

class LocalProjectIndex {
  constructor(root) {
    this.root = path.resolve(root);
    this.entries = new Map();
    this.lastStats = { indexed: 0, reused: 0, removed: 0, total: 0 };
  }

  update({ openFiles = [], modifiedFiles = [] } = {}) {
    const rules = readIgnoreRules(this.root);
    const open = new Set(openFiles.map(slash));
    const modified = new Set(modifiedFiles.map(slash));
    const seen = new Set();
    const stats = { indexed: 0, reused: 0, removed: 0, total: 0 };
    const walk = (dir, rel = "", depth = 0) => {
      if (depth > 12 || stats.total >= 10_000) return;
      let items;
      try { items = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const item of items) {
        const relative = slash(rel ? `${rel}/${item.name}` : item.name);
        if (ignored(relative + (item.isDirectory() ? "/" : ""), rules)) continue;
        const absolute = path.join(dir, item.name);
        if (item.isDirectory()) { walk(absolute, relative, depth + 1); continue; }
        let stat;
        try { stat = fs.statSync(absolute); } catch { continue; }
        if (stat.size > 1_500_000) continue;
        seen.add(relative); stats.total++;
        const previous = this.entries.get(relative);
        if (previous && previous.size === stat.size && previous.mtimeMs === stat.mtimeMs) {
          previous.open = open.has(relative); previous.modified = modified.has(relative);
          stats.reused++; continue;
        }
        let content;
        try { content = fs.readFileSync(absolute, "utf8"); } catch { continue; }
        if (content.includes("\u0000")) continue;
        const nextHash = hash(content);
        if (previous && previous.hash === nextHash) {
          previous.mtimeMs = stat.mtimeMs; previous.open = open.has(relative); previous.modified = modified.has(relative);
          stats.reused++; continue;
        }
        const entry = analyze(relative, content, stat, open);
        entry.modified = modified.has(relative);
        this.entries.set(relative, entry); stats.indexed++;
      }
    };
    walk(this.root);
    for (const key of this.entries.keys()) if (!seen.has(key)) { this.entries.delete(key); stats.removed++; }
    this.lastStats = stats;
    return stats;
  }

  search(query, { topK = 12 } = {}) {
    const terms = [...new Set(String(query || "").toLowerCase().match(/[\p{L}\p{N}_$.-]{2,}/gu) || [])];
    return [...this.entries.values()].map((entry) => {
      const pathText = entry.path.toLowerCase();
      const symbolText = entry.symbols.join(" ").toLowerCase();
      const relationText = entry.relations.join(" ").toLowerCase();
      let score = entry.open ? 5 : 0;
      if (entry.modified) score += 8;
      for (const term of terms) {
        if (pathText.includes(term)) score += 6;
        if (symbolText.includes(term)) score += 10;
        if (relationText.includes(term)) score += 4;
      }
      return { ...entry, score };
    }).filter((item) => item.score > 0 || terms.length === 0)
      .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, topK);
  }

  context(query, options = {}) {
    return this.search(query, options).map((item) =>
      `${item.path} | ${item.language} | ${item.size}B | ${item.hash} | ${item.summary}${item.imports.length ? ` | imports: ${item.imports.slice(0, 8).join(",")}` : ""}`,
    ).join("\n");
  }
}

module.exports = { LocalProjectIndex, ignored, readIgnoreRules, languageOf };
