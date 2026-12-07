import { appendPcm, concatSamples, encodeWav } from "@/lib/pcm";

const SAMPLE_RATE = 24000;

export class PcmPlayer {
  readonly ctx: AudioContext;
  readonly analyser: AnalyserNode;
  private next = 0;
  private carry: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
  private parts: Int16Array[] = [];
  private sources = new Set<AudioBufferSourceNode>();
  private stopped = false;

  constructor(ctx: AudioContext) {
    this.ctx = ctx;
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 256;
    this.analyser.connect(ctx.destination);
  }

  push(bytes: Uint8Array<ArrayBufferLike>) {
    if (this.stopped || bytes.length === 0) return;
    const { samples, carry } = appendPcm(this.carry, bytes);
    this.carry = carry;
    if (samples.length === 0) return;
    this.parts.push(samples);

    const buffer = this.ctx.createBuffer(1, samples.length, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i]! / 32768;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.analyser);
    const lead = 0.07;
    if (this.next < this.ctx.currentTime + 0.02) this.next = this.ctx.currentTime + lead;
    source.start(this.next);
    this.next += buffer.duration;
    this.sources.add(source);
    source.onended = () => this.sources.delete(source);
  }

  stop() {
    this.stopped = true;
    for (const source of this.sources) {
      try {
        source.stop();
      } catch {
        /* already stopped */
      }
    }
    this.sources.clear();
    this.next = 0;
  }

  get queuedSeconds() {
    return Math.max(0, this.next - this.ctx.currentTime);
  }

  wavBytes(): Uint8Array | null {
    if (this.parts.length === 0) return null;
    return encodeWav(concatSamples(this.parts), SAMPLE_RATE);
  }
}
