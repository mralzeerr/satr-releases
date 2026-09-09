export class LearningVoice extends EventTarget {
  #client;
  #audio = null;
  #segments = [];
  #index = 0;
  #settings = { dialect: "الإماراتية", gender: "female", voice: "coral", speed: 1, volume: 0.85, codeMode: "explain" };

  constructor(client) {
    super();
    this.#client = client;
  }

  configure(settings) { this.#settings = { ...this.#settings, ...settings }; }
  setSegments(segments) { this.stop(); this.#segments = segments.filter(Boolean); this.#index = 0; this.#emit(); }
  get position() { return { current: this.#segments.length ? this.#index + 1 : 0, total: this.#segments.length }; }

  async play(index = this.#index) {
    if (!this.#segments.length) return;
    this.#index = Math.max(0, Math.min(index, this.#segments.length - 1));
    this.stop(false);
    this.#emit("loading");
    const blob = await this.#client.speech({ text: this.#segments[this.#index], ...this.#settings });
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.volume = this.#settings.volume;
    audio.playbackRate = this.#settings.speed;
    audio.onended = () => {
      URL.revokeObjectURL(url);
      if (this.#index < this.#segments.length - 1) this.play(this.#index + 1).catch((error) => this.#error(error));
      else this.#emit("ended");
    };
    audio.onerror = () => this.#error(new Error("تعذر تشغيل الصوت الطبيعي."));
    this.#audio = audio;
    await audio.play();
    this.#emit("playing");
  }

  pauseOrResume() {
    if (!this.#audio) return this.play().catch((error) => this.#error(error));
    if (this.#audio.paused) this.#audio.play().then(() => this.#emit("playing")).catch((error) => this.#error(error));
    else { this.#audio.pause(); this.#emit("paused"); }
  }
  previous() { return this.play(this.#index - 1); }
  next() { return this.play(this.#index + 1); }
  replay() { return this.play(this.#index); }
  stop(clear = true) { if (this.#audio) { this.#audio.pause(); this.#audio.src = ""; this.#audio = null; } if (clear) this.#segments = []; this.#emit("stopped"); }
  #emit(state = "ready") { this.dispatchEvent(new CustomEvent("state", { detail: { state, index: this.#index, text: this.#segments[this.#index] || "", ...this.position } })); }
  #error(error) { this.dispatchEvent(new CustomEvent("error", { detail: error.message })); }
}

export function splitEducationalText(text, codeMode = "skip") {
  let content = String(text || "");
  if (codeMode === "skip") content = content.replace(/```[\s\S]*?```/g, "");
  else if (codeMode === "explain") content = content.replace(/```[\s\S]*?```/g, " يتضمن الرد مثالًا برمجيًا معروضًا على الشاشة. ");
  else content = content.replace(/```(?:\w+)?\s*([\s\S]*?)```/g, "$1");
  return content.split(/(?<=[.!؟。])\s+|\n{2,}/).map((part) => part.trim()).filter(Boolean);
}
