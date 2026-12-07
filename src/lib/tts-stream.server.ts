import { WebSocket as UpstreamSocket } from "ws";
import { LANGUAGE_IDS, MAX_CHARS } from "@/lib/voices";

const VOICE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;

export type TtsInput = {
  text: string;
  voice: string;
  language: string;
  speed: number;
  latency: 0 | 1 | 2;
};

class UpstreamError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function fail(message: string, status: number): Response {
  return Response.json({ error: message }, { status });
}

function friendly(status: number, raw: string): string {
  const text = raw.replace(/\s+/g, " ").trim();
  const lower = text.toLowerCase();
  if (
    status === 401 ||
    status === 402 ||
    status === 403 ||
    lower.includes("credit") ||
    lower.includes("subscription") ||
    lower.includes("permission")
  ) {
    return "Voice is unavailable. This account is out of credits or not allowed to use speech.";
  }
  if (!text) return "The voice service did not respond.";
  return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}

export function parseTtsInput(body: unknown): { ok: true; data: TtsInput } | { ok: false; error: string } {
  if (!body || typeof body !== "object") return { ok: false, error: "Send a JSON body." };
  const raw = body as Record<string, unknown>;
  const text = typeof raw.text === "string" ? raw.text.trim() : "";
  if (!text) return { ok: false, error: "Write something to speak." };
  if (text.length > MAX_CHARS) return { ok: false, error: `Keep it under ${MAX_CHARS} characters.` };

  const voice = typeof raw.voice === "string" ? raw.voice.trim() : "eve";
  if (!VOICE_RE.test(voice)) return { ok: false, error: "That voice id is not valid." };

  const language = typeof raw.language === "string" ? raw.language : "en";
  if (!LANGUAGE_IDS.has(language)) return { ok: false, error: "That language is not supported." };

  const speedNum = typeof raw.speed === "number" ? raw.speed : 1;
  if (!Number.isFinite(speedNum) || speedNum < 0.7 || speedNum > 1.5) {
    return { ok: false, error: "Speed must be between 0.7 and 1.5." };
  }
  const speed = Math.round(speedNum * 10) / 10;

  const latencyNum = raw.latency;
  if (latencyNum !== 0 && latencyNum !== 1 && latencyNum !== 2) {
    return { ok: false, error: "Latency must be 0, 1, or 2." };
  }

  return { ok: true, data: { text, voice, language, speed, latency: latencyNum } };
}

function connect(url: string, apiKey: string): Promise<UpstreamSocket> {
  return new Promise((resolve, reject) => {
    const ws = new UpstreamSocket(url, {
      headers: { Authorization: `Bearer ${apiKey}` },
      handshakeTimeout: 12_000,
    });
    let settled = false;
    const finish = (err?: Error) => {
      if (settled) return;
      settled = true;
      if (err) {
        ws.removeAllListeners();
        ws.on("error", () => {});
        try {
          ws.terminate();
        } catch {
          /* already closed */
        }
        reject(err);
      } else {
        ws.removeAllListeners("unexpected-response");
        resolve(ws);
      }
    };

    ws.once("open", () => finish());
    ws.once("error", (err) => {
      const message = err instanceof Error ? err.message : "Could not reach the voice service.";
      const status = /403/.test(message) ? 403 : /401/.test(message) ? 401 : 502;
      finish(new UpstreamError(message, status));
    });
    ws.on("unexpected-response", (_req, res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer | string) => {
        chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
      });
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let message = `Voice service returned ${res.statusCode ?? 502}.`;
        try {
          const json = JSON.parse(text) as { error?: string; message?: string };
          if (typeof json.error === "string" && json.error) message = json.error;
          else if (typeof json.message === "string" && json.message) message = json.message;
        } catch {
          if (text.trim()) message = text.trim();
        }
        finish(new UpstreamError(message, res.statusCode ?? 502));
      });
    });
  });
}

export async function handleTtsRequest(request: Request): Promise<Response> {
  let payload: unknown;
  try {
    payload = await request.json();
  } catch {
    return fail("Send a JSON body.", 400);
  }

  const parsed = parseTtsInput(payload);
  if (!parsed.ok) return fail(parsed.error, 400);

  const apiKey = process.env.XAI_API_KEY?.trim();
  if (!apiKey) return fail("Voice is not available in this environment.", 503);

  const { text, voice, language, speed, latency } = parsed.data;
  const params = new URLSearchParams({
    language,
    voice,
    codec: "pcm",
    sample_rate: "24000",
    speed: String(speed),
    optimize_streaming_latency: String(latency),
    text_normalization: "true",
  });

  let ws: UpstreamSocket;
  try {
    ws = await connect(`wss://api.x.ai/v1/tts?${params.toString()}`, apiKey);
  } catch (err) {
    const status = err instanceof UpstreamError ? err.status : 502;
    const message = err instanceof Error ? err.message : "Could not reach the voice service.";
    return fail(friendly(status, message), status >= 400 && status < 600 ? status : 502);
  }

  ws.send(JSON.stringify({ type: "text.delta", delta: text }));
  ws.send(JSON.stringify({ type: "text.done" }));

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = () => {
        if (closed) return;
        closed = true;
        clearTimeout(timer);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };
      const send = (event: string, data: unknown) => {
        if (closed) return;
        controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
      };
      const timer = setTimeout(() => {
        send("error", { message: "The voice stream timed out." });
        try {
          ws.close();
        } catch {
          /* ignore */
        }
        close();
      }, 90_000);

      ws.on("message", (raw: Buffer | string) => {
        let msg: { type?: string; delta?: string; message?: string; trace_id?: string };
        try {
          msg = JSON.parse(raw.toString()) as typeof msg;
        } catch {
          send("error", { message: "The voice service sent an unreadable frame." });
          try {
            ws.close();
          } catch {
            /* ignore */
          }
          close();
          return;
        }
        if (msg.type === "audio.delta" && typeof msg.delta === "string") {
          send("audio", { delta: msg.delta });
        } else if (msg.type === "audio.done") {
          send("done", { trace_id: msg.trace_id ?? null });
          try {
            ws.close();
          } catch {
            /* ignore */
          }
          close();
        } else if (msg.type === "error") {
          send("error", { message: msg.message || "The voice service reported an error." });
          try {
            ws.close();
          } catch {
            /* ignore */
          }
          close();
        }
      });

      ws.on("error", (err: Error) => {
        send("error", { message: err.message || "The voice connection failed." });
        close();
      });

      ws.on("close", () => close());
    },
    cancel() {
      try {
        ws.close();
      } catch {
        /* ignore */
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
