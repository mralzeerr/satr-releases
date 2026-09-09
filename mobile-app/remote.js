function normalizeServerUrl(value) {
  const url = new URL(value);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("يجب أن يستخدم الخادم HTTPS. يُسمح بـHTTP على localhost للتطوير فقط.");
  }
  url.pathname = url.pathname.replace(/\/$/, "");
  return url;
}

export class SecureWorkspaceClient extends EventTarget {
  #baseUrl = null;
  #token = "";
  #socket = null;

  get connected() { return Boolean(this.#baseUrl && this.#token); }
  get serverName() { return this.#baseUrl?.host || ""; }

  async connect(serverUrl, shortLivedToken) {
    if (!shortLivedToken || shortLivedToken.length < 8) throw new Error("رمز الجلسة غير صالح.");
    const url = normalizeServerUrl(serverUrl);
    const response = await fetch(new URL("/api/mobile/session", url), {
      headers: { Authorization: `Bearer ${shortLivedToken}`, Accept: "application/json" },
      cache: "no-store",
      credentials: "omit",
    });
    if (!response.ok) throw new Error(`رفض الخادم الجلسة (${response.status}).`);
    const session = await response.json();
    if (!session?.ok) throw new Error("لم يؤكد الخادم صلاحية الجلسة.");
    this.#baseUrl = url;
    this.#token = shortLivedToken;
    this.dispatchEvent(new CustomEvent("connected", { detail: session }));
    return session;
  }

  disconnect() {
    this.#socket?.close(1000, "client disconnect");
    this.#socket = null;
    this.#token = "";
    this.#baseUrl = null;
    this.dispatchEvent(new Event("disconnected"));
  }

  async request(path, options = {}) {
    if (!this.connected) throw new Error("اربط مساحة عمل آمنة أولًا.");
    const response = await fetch(new URL(path, this.#baseUrl), {
      ...options,
      headers: {
        Authorization: `Bearer ${this.#token}`,
        Accept: options.accept || "application/json",
        ...(options.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
        ...options.headers,
      },
      cache: "no-store",
      credentials: "omit",
    });
    if (!response.ok) {
      const detail = await response.json().catch(() => null);
      throw new Error(detail?.error || `فشل الطلب (${response.status}).`);
    }
    return response;
  }

  async chat(payload) {
    const response = await this.request("/api/mobile/chat", { method: "POST", body: JSON.stringify(payload) });
    return response.json();
  }

  async speech(payload) {
    const response = await this.request("/api/mobile/tts", { method: "POST", body: JSON.stringify(payload), accept: "audio/wav" });
    return response.blob();
  }

  openTerminal() {
    if (!this.connected) throw new Error("اربط مساحة عمل آمنة أولًا.");
    const socketUrl = new URL("/api/mobile/terminal", this.#baseUrl);
    socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
    const socket = new WebSocket(socketUrl);
    this.#socket = socket;
    socket.addEventListener("open", () => socket.send(JSON.stringify({ type: "authenticate", token: this.#token })));
    socket.addEventListener("message", (event) => {
      let message;
      try { message = JSON.parse(event.data); } catch { message = { type: "output", data: String(event.data) }; }
      this.dispatchEvent(new CustomEvent("terminal", { detail: message }));
    });
    socket.addEventListener("close", () => this.dispatchEvent(new Event("terminalclose")));
    socket.addEventListener("error", () => this.dispatchEvent(new CustomEvent("error", { detail: "تعذر اتصال الطرفية الآمن." })));
    return socket;
  }

  sendTerminal(command) {
    if (this.#socket?.readyState !== WebSocket.OPEN) throw new Error("الطرفية غير متصلة.");
    this.#socket.send(JSON.stringify({ type: "command", command }));
  }

  sendTerminalControl(action) {
    if (this.#socket?.readyState !== WebSocket.OPEN) throw new Error("الطرفية غير متصلة.");
    this.#socket.send(JSON.stringify({ type: "control", action }));
  }
}
