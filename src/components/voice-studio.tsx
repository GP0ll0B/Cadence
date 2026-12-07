import { useEffect, useId, useRef, useState } from "react";
import { Download, Square, Play } from "lucide-react";
import { decodeBase64 } from "@/lib/pcm";
import { PcmPlayer } from "@/lib/pcm-player";
import { DEMO_LINES, LANGUAGES, MAX_CHARS, VOICES } from "@/lib/voices";

type Phase = "idle" | "connecting" | "streaming" | "done" | "error";

type Meter = {
  chunks: number;
  bytes: number;
  firstMs: number | null;
};

const EMPTY_METER: Meter = { chunks: 0, bytes: 0, firstMs: null };

function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  return `${(n / 1024).toFixed(n < 10_240 ? 1 : 0)} KB`;
}

async function readSse(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: string, data: string) => void,
  signal: AbortSignal,
) {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  const abort = () => {
    void reader.cancel();
  };
  signal.addEventListener("abort", abort);
  try {
    while (!signal.aborted) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let split = buffer.indexOf("\n\n");
      while (split !== -1) {
        const raw = buffer.slice(0, split);
        buffer = buffer.slice(split + 2);
        let event = "message";
        const data: string[] = [];
        for (const line of raw.split("\n")) {
          if (line.startsWith("event:")) event = line.slice(6).trim();
          else if (line.startsWith("data:")) data.push(line.slice(5).trim());
        }
        if (data.length) onEvent(event, data.join("\n"));
        split = buffer.indexOf("\n\n");
      }
    }
  } finally {
    signal.removeEventListener("abort", abort);
  }
}

export function VoiceStudio() {
  const textId = useId();
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ctxRef = useRef<AudioContext | null>(null);
  const playerRef = useRef<PcmPlayer | null>(null);
  const replayRef = useRef<HTMLAudioElement | null>(null);
  const replayUrl = useRef<string | null>(null);
  const frameRef = useRef<number>(0);
  const speakAbort = useRef<AbortController | null>(null);

  const [text, setText] = useState<string>(DEMO_LINES[0].text);
  const [voice, setVoice] = useState("eve");
  const [customVoice, setCustomVoice] = useState("");
  const [language, setLanguage] = useState("en");
  const [speed, setSpeed] = useState(1);
  const [latency, setLatency] = useState<0 | 1 | 2>(1);
  const [phase, setPhase] = useState<Phase>("idle");
  const [error, setError] = useState<string | null>(null);
  const [meter, setMeter] = useState<Meter>(EMPTY_METER);
  const [canDownload, setCanDownload] = useState(false);
  const [moreVoices, setMoreVoices] = useState(false);

  const busy = phase === "connecting" || phase === "streaming";
  const featured = VOICES.slice(0, 5);
  const rest = VOICES.slice(5);
  const shown = moreVoices ? VOICES : featured;
  const activeVoice = customVoice.trim() || voice;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const draw = () => {
      const player = playerRef.current;
      const c = canvasRef.current;
      if (!c) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = c.clientWidth;
      const h = c.clientHeight;
      if (c.width !== Math.floor(w * dpr) || c.height !== Math.floor(h * dpr)) {
        c.width = Math.floor(w * dpr);
        c.height = Math.floor(h * dpr);
      }
      const g = c.getContext("2d");
      if (!g) return;
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const style = getComputedStyle(c);
      g.strokeStyle = style.color;
      g.globalAlpha = 0.85;
      g.lineWidth = 1.5;
      g.beginPath();
      const bars = 48;
      const gap = 3;
      const bw = (w - gap * (bars - 1)) / bars;
      const data = new Uint8Array(player?.analyser.frequencyBinCount ?? 128);
      if (player && !reduce) player.analyser.getByteFrequencyData(data);
      for (let i = 0; i < bars; i++) {
        const v = player && !reduce ? (data[i % data.length] ?? 0) / 255 : 0.08;
        const bh = Math.max(2, v * (h - 4));
        const x = i * (bw + gap);
        const y = (h - bh) / 2;
        g.moveTo(x, y);
        g.lineTo(x, y + bh);
      }
      g.stroke();
      frameRef.current = requestAnimationFrame(draw);
    };
    frameRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frameRef.current);
  }, []);

  useEffect(() => {
    return () => {
      playerRef.current?.stop();
      if (replayUrl.current) URL.revokeObjectURL(replayUrl.current);
      void ctxRef.current?.close();
    };
  }, []);

  function insertTag(snippet: string) {
    const area = areaRef.current;
    if (!area) {
      setText((t) => t + snippet);
      return;
    }
    const start = area.selectionStart ?? text.length;
    const end = area.selectionEnd ?? text.length;
    const next = text.slice(0, start) + snippet + text.slice(end);
    setText(next.slice(0, MAX_CHARS));
    requestAnimationFrame(() => {
      area.focus();
      const caret = start + snippet.length;
      area.setSelectionRange(caret, caret);
    });
  }

  function stopAll() {
    playerRef.current?.stop();
    playerRef.current = null;
    if (replayRef.current) {
      replayRef.current.pause();
      replayRef.current.currentTime = 0;
    }
  }

  async function speak() {
    setError(null);
    setCanDownload(false);
    stopAll();
    if (replayUrl.current) {
      URL.revokeObjectURL(replayUrl.current);
      replayUrl.current = null;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) throw new Error("This browser cannot play audio.");
    if (!ctxRef.current || ctxRef.current.state === "closed") ctxRef.current = new AudioCtx();
    const audioCtx = ctxRef.current;
    void audioCtx.resume();

    const started = performance.now();
    setPhase("connecting");
    setMeter(EMPTY_METER);

    const controller = new AbortController();
    speakAbort.current = controller;

    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          text,
          voice: activeVoice,
          language,
          speed,
          latency,
        }),
      });

      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || type.includes("application/json")) {
        let message = "The voice service refused the request.";
        try {
          const body = (await res.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          /* keep default */
        }
        throw new Error(message);
      }
      if (!res.body) throw new Error("The voice stream was empty.");

      const player = new PcmPlayer(audioCtx);
      playerRef.current = player;
      setPhase("streaming");

      await readSse(
        res.body,
        (event, data) => {
          const payload = JSON.parse(data) as { delta?: string; message?: string };
          if (event === "audio" && payload.delta) {
            const bytes = decodeBase64(payload.delta);
            player.push(bytes);
            setMeter((m) => ({
              chunks: m.chunks + 1,
              bytes: m.bytes + bytes.length,
              firstMs: m.firstMs ?? Math.round(performance.now() - started),
            }));
          } else if (event === "error") {
            throw new Error(payload.message || "The voice stream failed.");
          }
        },
        controller.signal,
      );

      if (controller.signal.aborted) return;
      const wav = player.wavBytes();
      if (!wav || wav.length <= 44) throw new Error("No audio came back.");
      const copy = new Uint8Array(wav.byteLength);
      copy.set(wav);
      const url = URL.createObjectURL(new Blob([copy], { type: "audio/wav" }));
      replayUrl.current = url;
      setCanDownload(true);
      setPhase("done");
    } catch (err) {
      const cancelled = controller.signal.aborted;
      if (!cancelled) controller.abort();
      if (cancelled) {
        setPhase("idle");
        return;
      }
      stopAll();
      setPhase("error");
      setError(err instanceof Error ? err.message : "Something went wrong.");
    }
  }

  function stop() {
    speakAbort.current?.abort();
    stopAll();
    setPhase("idle");
  }

  function download() {
    if (!replayUrl.current) return;
    const a = document.createElement("a");
    a.href = replayUrl.current;
    a.download = "cadence.wav";
    a.click();
  }

  function replay() {
    if (!replayUrl.current) return;
    const audio = replayRef.current ?? new Audio();
    replayRef.current = audio;
    audio.src = replayUrl.current;
    void audio.play();
  }

  const status =
    phase === "connecting"
      ? "Opening the voice stream"
      : phase === "streaming"
        ? meter.firstMs == null
          ? "Waiting for the first sound"
          : `Playing · first sound ${meter.firstMs} ms · ${meter.chunks} chunks · ${formatBytes(meter.bytes)}`
        : phase === "done"
          ? `Finished · first sound ${meter.firstMs ?? "—"} ms · ${formatBytes(meter.bytes)}`
          : phase === "error"
            ? "Stopped on an error"
            : "Ready";

  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12">
      <header className="flex flex-col gap-3">
        <p className="font-mono text-xs tracking-widest text-faint uppercase">Cadence</p>
        <h1 className="max-w-xl font-display text-4xl leading-tight text-fg sm:text-5xl">
          Speech, as it arrives.
        </h1>
        <p className="max-w-xl text-base leading-normal text-muted">
          Grok reads the line out loud and starts playing before the sentence is finished. The key stays on the server.
        </p>
      </header>

      <section className="flex flex-col gap-4 rounded-3xl border border-line bg-elevated p-4">
        <div className="flex items-baseline justify-between gap-3">
          <label htmlFor={textId} className="text-sm font-medium text-fg">
            Script
          </label>
          <span className="font-mono text-xs text-faint tabular-nums">
            {text.length}/{MAX_CHARS}
          </span>
        </div>
        <textarea
          id={textId}
          ref={areaRef}
          value={text}
          maxLength={MAX_CHARS}
          onChange={(e) => setText(e.target.value)}
          rows={6}
          className="min-h-36 w-full resize-y rounded-lg border border-line bg-bg px-3 py-3 text-base leading-normal text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
        />
        <div className="flex flex-wrap gap-2">
          {DEMO_LINES.map((line) => (
            <button
              key={line.id}
              type="button"
              className="h-11 rounded-lg border border-line bg-subtle px-3 text-sm text-fg"
              onClick={() => {
                setText(line.text);
                setLanguage(line.language);
              }}
            >
              {line.label}
            </button>
          ))}
          <button type="button" className="h-11 rounded-lg border border-line px-3 text-sm text-muted" onClick={() => insertTag("[pause]")}>
            [pause]
          </button>
          <button type="button" className="h-11 rounded-lg border border-line px-3 text-sm text-muted" onClick={() => insertTag("[laugh] ")}>
            [laugh]
          </button>
          <button
            type="button"
            className="h-11 rounded-lg border border-line px-3 text-sm text-muted"
            onClick={() => insertTag("<whisper></whisper>")}
          >
            whisper
          </button>
        </div>
      </section>

      <section className="flex flex-col gap-4">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium text-fg">Voice</h2>
          <button
            type="button"
            className="text-sm text-muted underline-offset-4 hover:underline"
            onClick={() => setMoreVoices((v) => !v)}
          >
            {moreVoices ? "Fewer voices" : "More voices"}
          </button>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((item) => {
            const selected = !customVoice.trim() && voice === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={selected}
                onClick={() => {
                  setVoice(item.id);
                  setCustomVoice("");
                }}
                className={
                  "flex min-h-16 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left " +
                  (selected ? "border-accent bg-subtle text-fg" : "border-line bg-elevated text-fg")
                }
              >
                <span className="text-sm font-medium">{item.name}</span>
                <span className="text-xs leading-normal text-muted">{item.tone}</span>
              </button>
            );
          })}
        </div>
        <label className="flex flex-col gap-2 text-sm text-muted">
          Custom voice id
          <input
            value={customVoice}
            onChange={(e) => setCustomVoice(e.target.value)}
            placeholder="Leave blank to use the voice above"
            spellCheck={false}
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-base text-fg outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent"
          />
        </label>
      </section>

      <section className="grid gap-4 sm:grid-cols-3">
        <label className="flex flex-col gap-2 text-sm text-muted">
          Language
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value)}
            className="h-11 rounded-lg border border-line bg-elevated px-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {LANGUAGES.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-2 text-sm text-muted">
          <span className="flex items-baseline justify-between">
            Speed
            <span className="font-mono text-xs text-faint tabular-nums">{speed.toFixed(1)}×</span>
          </span>
          <input
            type="range"
            min={0.7}
            max={1.5}
            step={0.1}
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className="h-11 accent-accent"
            aria-valuetext={`${speed.toFixed(1)} times`}
          />
        </label>
        <div className="flex flex-col gap-2 text-sm text-muted">
          First sound
          <div className="grid h-11 grid-cols-3 rounded-lg border border-line bg-elevated p-1">
            {(
              [
                [0, "Quality"],
                [1, "Balanced"],
                [2, "Fastest"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={latency === value}
                onClick={() => setLatency(value)}
                className={
                  "rounded-md text-xs " + (latency === value ? "bg-accent text-accent-fg" : "text-muted")
                }
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="flex flex-col gap-4 rounded-3xl border border-line bg-elevated p-4">
        <canvas ref={canvasRef} className="h-16 w-full text-accent" aria-hidden="true" />
        <p className="font-mono text-xs text-muted tabular-nums" aria-live="polite">
          {status}
        </p>
        {error ? (
          <p className="text-sm leading-normal text-danger" role="alert">
            {error}
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <button
            type="button"
            onClick={() => void speak()}
            disabled={busy || text.trim().length === 0}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-50"
          >
            <Play className="size-4" aria-hidden="true" />
            Speak
          </button>
          <button
            type="button"
            onClick={stop}
            disabled={!busy}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50"
          >
            <Square className="size-4" aria-hidden="true" />
            Stop
          </button>
          <button
            type="button"
            onClick={replay}
            disabled={!canDownload}
            className="inline-flex h-11 items-center justify-center rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50"
          >
            Replay
          </button>
          <button
            type="button"
            onClick={download}
            disabled={!canDownload}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50"
          >
            <Download className="size-4" aria-hidden="true" />
            WAV
          </button>
        </div>
        <p className="text-xs leading-normal text-faint">
          Speaking uses your voice quota. Nothing is generated until you press Speak. Tags like [laugh] and whisper tags are spoken, not read aloud as words.
        </p>
      </section>
    </main>
  );
}
