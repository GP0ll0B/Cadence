import { o as __toESM } from "../_runtime.mjs";
import { K as require_react, b as require_jsx_runtime } from "../_libs/@tanstack/react-router+[...].mjs";
import { i as Download, n as Square, r as Play } from "../_libs/lucide-react.mjs";
import { a as VOICES, i as MAX_CHARS, n as LANGUAGES, t as DEMO_LINES } from "./voices-CQuejb7N.mjs";
//#region node_modules/.nitro/vite/services/ssr/assets/routes-DXmzrXwn.js
var import_react = /* @__PURE__ */ __toESM(require_react());
var import_jsx_runtime = require_jsx_runtime();
/** Signed 16-bit little-endian mono PCM helpers. Safe to run without the DOM. */
function appendPcm(carry, chunk) {
	const merged = new Uint8Array(carry.length + chunk.length);
	merged.set(carry, 0);
	merged.set(chunk, carry.length);
	const even = merged.length - merged.length % 2;
	const samples = new Int16Array(even / 2);
	const view = new DataView(merged.buffer, merged.byteOffset, even);
	for (let i = 0; i < samples.length; i++) samples[i] = view.getInt16(i * 2, true);
	const rest = merged.subarray(even);
	const nextCarry = new Uint8Array(rest.length);
	nextCarry.set(rest);
	return {
		samples,
		carry: nextCarry
	};
}
function concatSamples(parts) {
	let n = 0;
	for (const p of parts) n += p.length;
	const out = new Int16Array(n);
	let o = 0;
	for (const p of parts) {
		out.set(p, o);
		o += p.length;
	}
	return out;
}
function encodeWav(samples, sampleRate) {
	const dataSize = samples.length * 2;
	const buf = new ArrayBuffer(44 + dataSize);
	const view = new DataView(buf);
	const write = (offset, text) => {
		for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
	};
	write(0, "RIFF");
	view.setUint32(4, 36 + dataSize, true);
	write(8, "WAVE");
	write(12, "fmt ");
	view.setUint32(16, 16, true);
	view.setUint16(20, 1, true);
	view.setUint16(22, 1, true);
	view.setUint32(24, sampleRate, true);
	view.setUint32(28, sampleRate * 2, true);
	view.setUint16(32, 2, true);
	view.setUint16(34, 16, true);
	write(36, "data");
	view.setUint32(40, dataSize, true);
	let offset = 44;
	for (let i = 0; i < samples.length; i++, offset += 2) view.setInt16(offset, samples[i], true);
	return new Uint8Array(buf);
}
function decodeBase64(b64) {
	const bin = atob(b64);
	const out = new Uint8Array(bin.length);
	for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
	return out;
}
var SAMPLE_RATE = 24e3;
var PcmPlayer = class {
	ctx;
	analyser;
	next = 0;
	carry = /* @__PURE__ */ new Uint8Array(0);
	parts = [];
	sources = /* @__PURE__ */ new Set();
	stopped = false;
	constructor(ctx) {
		this.ctx = ctx;
		this.analyser = ctx.createAnalyser();
		this.analyser.fftSize = 256;
		this.analyser.connect(ctx.destination);
	}
	push(bytes) {
		if (this.stopped || bytes.length === 0) return;
		const { samples, carry } = appendPcm(this.carry, bytes);
		this.carry = carry;
		if (samples.length === 0) return;
		this.parts.push(samples);
		const buffer = this.ctx.createBuffer(1, samples.length, SAMPLE_RATE);
		const channel = buffer.getChannelData(0);
		for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
		const source = this.ctx.createBufferSource();
		source.buffer = buffer;
		source.connect(this.analyser);
		const lead = .07;
		if (this.next < this.ctx.currentTime + .02) this.next = this.ctx.currentTime + lead;
		source.start(this.next);
		this.next += buffer.duration;
		this.sources.add(source);
		source.onended = () => this.sources.delete(source);
	}
	stop() {
		this.stopped = true;
		for (const source of this.sources) try {
			source.stop();
		} catch {}
		this.sources.clear();
		this.next = 0;
	}
	get queuedSeconds() {
		return Math.max(0, this.next - this.ctx.currentTime);
	}
	wavBytes() {
		if (this.parts.length === 0) return null;
		return encodeWav(concatSamples(this.parts), SAMPLE_RATE);
	}
};
var EMPTY_METER = {
	chunks: 0,
	bytes: 0,
	firstMs: null
};
function formatBytes(n) {
	if (n < 1024) return `${n} B`;
	return `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB`;
}
async function readSse(body, onEvent, signal) {
	const reader = body.getReader();
	const decoder = new TextDecoder();
	let buffer = "";
	const abort = () => {
		reader.cancel();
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
				const data = [];
				for (const line of raw.split("\n")) if (line.startsWith("event:")) event = line.slice(6).trim();
				else if (line.startsWith("data:")) data.push(line.slice(5).trim());
				if (data.length) onEvent(event, data.join("\n"));
				split = buffer.indexOf("\n\n");
			}
		}
	} finally {
		signal.removeEventListener("abort", abort);
	}
}
function VoiceStudio() {
	const textId = (0, import_react.useId)();
	const areaRef = (0, import_react.useRef)(null);
	const canvasRef = (0, import_react.useRef)(null);
	const ctxRef = (0, import_react.useRef)(null);
	const playerRef = (0, import_react.useRef)(null);
	const replayRef = (0, import_react.useRef)(null);
	const replayUrl = (0, import_react.useRef)(null);
	const frameRef = (0, import_react.useRef)(0);
	const speakAbort = (0, import_react.useRef)(null);
	const [text, setText] = (0, import_react.useState)(DEMO_LINES[0].text);
	const [voice, setVoice] = (0, import_react.useState)("eve");
	const [customVoice, setCustomVoice] = (0, import_react.useState)("");
	const [language, setLanguage] = (0, import_react.useState)("en");
	const [speed, setSpeed] = (0, import_react.useState)(1);
	const [latency, setLatency] = (0, import_react.useState)(1);
	const [phase, setPhase] = (0, import_react.useState)("idle");
	const [error, setError] = (0, import_react.useState)(null);
	const [meter, setMeter] = (0, import_react.useState)(EMPTY_METER);
	const [canDownload, setCanDownload] = (0, import_react.useState)(false);
	const [moreVoices, setMoreVoices] = (0, import_react.useState)(false);
	const busy = phase === "connecting" || phase === "streaming";
	const featured = VOICES.slice(0, 5);
	VOICES.slice(5);
	const shown = moreVoices ? VOICES : featured;
	const activeVoice = customVoice.trim() || voice;
	(0, import_react.useEffect)(() => {
		if (!canvasRef.current) return;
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
			g.strokeStyle = getComputedStyle(c).color;
			g.globalAlpha = .85;
			g.lineWidth = 1.5;
			g.beginPath();
			const bars = 48;
			const gap = 3;
			const bw = (w - 141) / bars;
			const data = new Uint8Array(player?.analyser.frequencyBinCount ?? 128);
			if (player && !reduce) player.analyser.getByteFrequencyData(data);
			for (let i = 0; i < bars; i++) {
				const v = player && !reduce ? (data[i % data.length] ?? 0) / 255 : .08;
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
	(0, import_react.useEffect)(() => {
		return () => {
			playerRef.current?.stop();
			if (replayUrl.current) URL.revokeObjectURL(replayUrl.current);
			ctxRef.current?.close();
		};
	}, []);
	function insertTag(snippet) {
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
		const AudioCtx = window.AudioContext || window.webkitAudioContext;
		if (!AudioCtx) throw new Error("This browser cannot play audio.");
		if (!ctxRef.current || ctxRef.current.state === "closed") ctxRef.current = new AudioCtx();
		const audioCtx = ctxRef.current;
		audioCtx.resume();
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
					latency
				})
			});
			const type = res.headers.get("content-type") ?? "";
			if (!res.ok || type.includes("application/json")) {
				let message = "The voice service refused the request.";
				try {
					const body = await res.json();
					if (body.error) message = body.error;
				} catch {}
				throw new Error(message);
			}
			if (!res.body) throw new Error("The voice stream was empty.");
			const player = new PcmPlayer(audioCtx);
			playerRef.current = player;
			setPhase("streaming");
			await readSse(res.body, (event, data) => {
				const payload = JSON.parse(data);
				if (event === "audio" && payload.delta) {
					const bytes = decodeBase64(payload.delta);
					player.push(bytes);
					setMeter((m) => ({
						chunks: m.chunks + 1,
						bytes: m.bytes + bytes.length,
						firstMs: m.firstMs ?? Math.round(performance.now() - started)
					}));
				} else if (event === "error") throw new Error(payload.message || "The voice stream failed.");
			}, controller.signal);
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
		audio.play();
	}
	const status = phase === "connecting" ? "Opening the voice stream" : phase === "streaming" ? meter.firstMs == null ? "Waiting for the first sound" : `Playing · first sound ${meter.firstMs} ms · ${meter.chunks} chunks · ${formatBytes(meter.bytes)}` : phase === "done" ? `Finished · first sound ${meter.firstMs ?? "—"} ms · ${formatBytes(meter.bytes)}` : phase === "error" ? "Stopped on an error" : "Ready";
	return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("main", {
		className: "mx-auto flex w-full max-w-5xl flex-col gap-8 px-5 py-8 sm:px-8 sm:py-12",
		children: [
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("header", {
				className: "flex flex-col gap-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "font-mono text-xs tracking-widest text-faint uppercase",
						children: "Cadence"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h1", {
						className: "max-w-xl font-display text-4xl leading-tight text-fg sm:text-5xl",
						children: "Speech, as it arrives."
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "max-w-xl text-base leading-normal text-muted",
						children: "Grok reads the line out loud and starts playing before the sentence is finished. The key stays on the server."
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "flex flex-col gap-4 rounded-3xl border border-line bg-elevated p-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-baseline justify-between gap-3",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("label", {
							htmlFor: textId,
							className: "text-sm font-medium text-fg",
							children: "Script"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
							className: "font-mono text-xs text-faint tabular-nums",
							children: [
								text.length,
								"/",
								MAX_CHARS
							]
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("textarea", {
						id: textId,
						ref: areaRef,
						value: text,
						maxLength: MAX_CHARS,
						onChange: (e) => setText(e.target.value),
						rows: 6,
						className: "min-h-36 w-full resize-y rounded-lg border border-line bg-bg px-3 py-3 text-base leading-normal text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-wrap gap-2",
						children: [
							DEMO_LINES.map((line) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-lg border border-line bg-subtle px-3 text-sm text-fg",
								onClick: () => {
									setText(line.text);
									setLanguage(line.language);
								},
								children: line.label
							}, line.id)),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-lg border border-line px-3 text-sm text-muted",
								onClick: () => insertTag("[pause]"),
								children: "[pause]"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-lg border border-line px-3 text-sm text-muted",
								onClick: () => insertTag("[laugh] "),
								children: "[laugh]"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								className: "h-11 rounded-lg border border-line px-3 text-sm text-muted",
								onClick: () => insertTag("<whisper></whisper>"),
								children: "whisper"
							})
						]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "flex flex-col gap-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex items-baseline justify-between",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("h2", {
							className: "text-sm font-medium text-fg",
							children: "Voice"
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
							type: "button",
							className: "text-sm text-muted underline-offset-4 hover:underline",
							onClick: () => setMoreVoices((v) => !v),
							children: moreVoices ? "Fewer voices" : "More voices"
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
						className: "grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5",
						children: shown.map((item) => {
							const selected = !customVoice.trim() && voice === item.id;
							return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								"aria-pressed": selected,
								onClick: () => {
									setVoice(item.id);
									setCustomVoice("");
								},
								className: "flex min-h-16 flex-col items-start justify-center rounded-lg border px-3 py-2 text-left " + (selected ? "border-accent bg-subtle text-fg" : "border-line bg-elevated text-fg"),
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-sm font-medium",
									children: item.name
								}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("span", {
									className: "text-xs leading-normal text-muted",
									children: item.tone
								})]
							}, item.id);
						})
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "flex flex-col gap-2 text-sm text-muted",
						children: ["Custom voice id", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							value: customVoice,
							onChange: (e) => setCustomVoice(e.target.value),
							placeholder: "Leave blank to use the voice above",
							spellCheck: false,
							className: "h-11 rounded-lg border border-line bg-elevated px-3 text-base text-fg outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-accent"
						})]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "grid gap-4 sm:grid-cols-3",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "flex flex-col gap-2 text-sm text-muted",
						children: ["Language", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("select", {
							value: language,
							onChange: (e) => setLanguage(e.target.value),
							className: "h-11 rounded-lg border border-line bg-elevated px-3 text-base text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent",
							children: LANGUAGES.map((item) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("option", {
								value: item.id,
								children: item.label
							}, item.id))
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("label", {
						className: "flex flex-col gap-2 text-sm text-muted",
						children: [/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
							className: "flex items-baseline justify-between",
							children: ["Speed", /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("span", {
								className: "font-mono text-xs text-faint tabular-nums",
								children: [speed.toFixed(1), "×"]
							})]
						}), /* @__PURE__ */ (0, import_jsx_runtime.jsx)("input", {
							type: "range",
							min: .7,
							max: 1.5,
							step: .1,
							value: speed,
							onChange: (e) => setSpeed(Number(e.target.value)),
							className: "h-11 accent-accent",
							"aria-valuetext": `${speed.toFixed(1)} times`
						})]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-col gap-2 text-sm text-muted",
						children: ["First sound", /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", {
							className: "grid h-11 grid-cols-3 rounded-lg border border-line bg-elevated p-1",
							children: [
								[0, "Quality"],
								[1, "Balanced"],
								[2, "Fastest"]
							].map(([value, label]) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								"aria-pressed": latency === value,
								onClick: () => setLatency(value),
								className: "rounded-md text-xs " + (latency === value ? "bg-accent text-accent-fg" : "text-muted"),
								children: label
							}, value))
						})]
					})
				]
			}),
			/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("section", {
				className: "flex flex-col gap-4 rounded-3xl border border-line bg-elevated p-4",
				children: [
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("canvas", {
						ref: canvasRef,
						className: "h-16 w-full text-accent",
						"aria-hidden": "true"
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "font-mono text-xs text-muted tabular-nums",
						"aria-live": "polite",
						children: status
					}),
					error ? /* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-sm leading-normal text-danger",
						role: "alert",
						children: error
					}) : null,
					/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", {
						className: "flex flex-col gap-2 sm:flex-row",
						children: [
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: () => void speak(),
								disabled: busy || text.trim().length === 0,
								className: "inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-lg bg-accent px-4 text-sm font-medium text-accent-fg disabled:opacity-50",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Play, {
									className: "size-4",
									"aria-hidden": "true"
								}), "Speak"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: stop,
								disabled: !busy,
								className: "inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Square, {
									className: "size-4",
									"aria-hidden": "true"
								}), "Stop"]
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", {
								type: "button",
								onClick: replay,
								disabled: !canDownload,
								className: "inline-flex h-11 items-center justify-center rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50",
								children: "Replay"
							}),
							/* @__PURE__ */ (0, import_jsx_runtime.jsxs)("button", {
								type: "button",
								onClick: download,
								disabled: !canDownload,
								className: "inline-flex h-11 items-center justify-center gap-2 rounded-lg border border-line px-4 text-sm text-fg disabled:opacity-50",
								children: [/* @__PURE__ */ (0, import_jsx_runtime.jsx)(Download, {
									className: "size-4",
									"aria-hidden": "true"
								}), "WAV"]
							})
						]
					}),
					/* @__PURE__ */ (0, import_jsx_runtime.jsx)("p", {
						className: "text-xs leading-normal text-faint",
						children: "Speaking uses your voice quota. Nothing is generated until you press Speak. Tags like [laugh] and whisper tags are spoken, not read aloud as words."
					})
				]
			})
		]
	});
}
function Home() {
	return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(VoiceStudio, {});
}
//#endregion
export { Home as component };
