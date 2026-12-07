import { i as MAX_CHARS, r as LANGUAGE_IDS } from "./voices-CQuejb7N.mjs";
import { t as import_websocket } from "../_libs/ws.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/tts-stream.server-BRUxdZ9e.js
var VOICE_RE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
var UpstreamError = class extends Error {
	status;
	constructor(message, status) {
		super(message);
		this.status = status;
	}
};
function fail(message, status) {
	return Response.json({ error: message }, { status });
}
function friendly(status, raw) {
	const text = raw.replace(/\s+/g, " ").trim();
	const lower = text.toLowerCase();
	if (status === 401 || status === 402 || status === 403 || lower.includes("credit") || lower.includes("subscription") || lower.includes("permission")) return "Voice is unavailable. This account is out of credits or not allowed to use speech.";
	if (!text) return "The voice service did not respond.";
	return text.length > 200 ? `${text.slice(0, 200)}…` : text;
}
function parseTtsInput(body) {
	if (!body || typeof body !== "object") return {
		ok: false,
		error: "Send a JSON body."
	};
	const raw = body;
	const text = typeof raw.text === "string" ? raw.text.trim() : "";
	if (!text) return {
		ok: false,
		error: "Write something to speak."
	};
	if (text.length > 2500) return {
		ok: false,
		error: `Keep it under ${MAX_CHARS} characters.`
	};
	const voice = typeof raw.voice === "string" ? raw.voice.trim() : "eve";
	if (!VOICE_RE.test(voice)) return {
		ok: false,
		error: "That voice id is not valid."
	};
	const language = typeof raw.language === "string" ? raw.language : "en";
	if (!LANGUAGE_IDS.has(language)) return {
		ok: false,
		error: "That language is not supported."
	};
	const speedNum = typeof raw.speed === "number" ? raw.speed : 1;
	if (!Number.isFinite(speedNum) || speedNum < .7 || speedNum > 1.5) return {
		ok: false,
		error: "Speed must be between 0.7 and 1.5."
	};
	const speed = Math.round(speedNum * 10) / 10;
	const latencyNum = raw.latency;
	if (latencyNum !== 0 && latencyNum !== 1 && latencyNum !== 2) return {
		ok: false,
		error: "Latency must be 0, 1, or 2."
	};
	return {
		ok: true,
		data: {
			text,
			voice,
			language,
			speed,
			latency: latencyNum
		}
	};
}
function connect(url, apiKey) {
	return new Promise((resolve, reject) => {
		const ws = new import_websocket.default(url, {
			headers: { Authorization: `Bearer ${apiKey}` },
			handshakeTimeout: 12e3
		});
		let settled = false;
		const finish = (err) => {
			if (settled) return;
			settled = true;
			if (err) {
				ws.removeAllListeners();
				ws.on("error", () => {});
				try {
					ws.terminate();
				} catch {}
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
			const chunks = [];
			res.on("data", (chunk) => {
				chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
			});
			res.on("end", () => {
				const text = Buffer.concat(chunks).toString("utf8");
				let message = `Voice service returned ${res.statusCode ?? 502}.`;
				try {
					const json = JSON.parse(text);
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
async function handleTtsRequest(request) {
	let payload;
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
		text_normalization: "true"
	});
	let ws;
	try {
		ws = await connect(`wss://api.x.ai/v1/tts?${params.toString()}`, apiKey);
	} catch (err) {
		const status = err instanceof UpstreamError ? err.status : 502;
		return fail(friendly(status, err instanceof Error ? err.message : "Could not reach the voice service."), status >= 400 && status < 600 ? status : 502);
	}
	ws.send(JSON.stringify({
		type: "text.delta",
		delta: text
	}));
	ws.send(JSON.stringify({ type: "text.done" }));
	const encoder = new TextEncoder();
	const stream = new ReadableStream({
		start(controller) {
			let closed = false;
			const close = () => {
				if (closed) return;
				closed = true;
				clearTimeout(timer);
				try {
					controller.close();
				} catch {}
			};
			const send = (event, data) => {
				if (closed) return;
				controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
			};
			const timer = setTimeout(() => {
				send("error", { message: "The voice stream timed out." });
				try {
					ws.close();
				} catch {}
				close();
			}, 9e4);
			ws.on("message", (raw) => {
				let msg;
				try {
					msg = JSON.parse(raw.toString());
				} catch {
					send("error", { message: "The voice service sent an unreadable frame." });
					try {
						ws.close();
					} catch {}
					close();
					return;
				}
				if (msg.type === "audio.delta" && typeof msg.delta === "string") send("audio", { delta: msg.delta });
				else if (msg.type === "audio.done") {
					send("done", { trace_id: msg.trace_id ?? null });
					try {
						ws.close();
					} catch {}
					close();
				} else if (msg.type === "error") {
					send("error", { message: msg.message || "The voice service reported an error." });
					try {
						ws.close();
					} catch {}
					close();
				}
			});
			ws.on("error", (err) => {
				send("error", { message: err.message || "The voice connection failed." });
				close();
			});
			ws.on("close", () => close());
		},
		cancel() {
			try {
				ws.close();
			} catch {}
		}
	});
	return new Response(stream, { headers: {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-cache, no-transform",
		Connection: "keep-alive",
		"X-Accel-Buffering": "no"
	} });
}
//#endregion
export { handleTtsRequest };
