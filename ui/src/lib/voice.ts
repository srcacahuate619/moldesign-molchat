/**
 * Microphone audio capture for MolChat:
 * 1) Live low-latency 16 kHz mono Int16 PCM streaming (`startLiveRecording`)
 *    via CSP-safe static AudioWorklet (`/pcm-worklet.js`) with automatic
 *    ScriptProcessorNode fallback, raw-mic silence recovery, and clean flushing.
 * 2) Batch fallback (`startRecording` + `toWavMono16`) for non-streaming STT
 *    backends and legacy callers.
 */

export function isVoiceSupported(): boolean {
  return (
    typeof navigator !== "undefined" &&
    !!navigator.mediaDevices?.getUserMedia &&
    typeof AudioContext !== "undefined"
  );
}

export interface Recording {
  stop: () => Promise<Blob>;
}

export interface LiveRecording {
  stop: () => Promise<Int16Array>;
}

/** Concatenate multiple Int16Array chunks into a single contiguous Int16Array. */
export function concatInt16(chunks: Int16Array[]): Int16Array {
  let total = 0;
  for (const c of chunks) total += c.length;
  const out = new Int16Array(total);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out;
}

class LinearResampler16k {
  private ratio: number;
  private phase = 0;
  private prevRaw = 0;
  private prevFilt = 0;
  private buf: number[] = [];
  private readonly chunkSize: number;

  constructor(sampleRate: number, chunkSize = 3840) {
    this.ratio = sampleRate / 16000;
    this.chunkSize = chunkSize;
  }

  push(channel: Float32Array): Int16Array | null {
    const r = this.ratio;
    const n = channel.length;
    if (n === 0) return null;
    const filt = new Float32Array(n);
    for (let j = 0; j < n; j++) {
      const a = j > 0 ? channel[j - 1] : this.prevRaw;
      const b = channel[j];
      const d = j + 1 < n ? channel[j + 1] : channel[j];
      filt[j] = r >= 2 ? (a + b + d) / 3 : b;
    }
    let t = this.phase;
    while (t < n - 1) {
      const k = Math.floor(t);
      const frac = t - k;
      const s0 = k < 0 ? this.prevFilt : filt[k];
      const s1 = filt[k + 1];
      const val = Math.max(-1, Math.min(1, s0 + (s1 - s0) * frac));
      this.buf.push(Math.round(val * 32767));
      t += r;
    }
    this.phase = t - n;
    this.prevRaw = channel[n - 1];
    this.prevFilt = filt[n - 1];
    if (this.buf.length >= this.chunkSize) {
      return this.flush();
    }
    return null;
  }

  flush(): Int16Array | null {
    if (this.buf.length === 0) return null;
    const out = Int16Array.from(this.buf);
    this.buf = [];
    return out;
  }
}

async function openMicGraph(
  raw: boolean,
  onPcm: (pcm: Int16Array) => void,
): Promise<{
  stream: MediaStream;
  ctx: AudioContext;
  teardown: () => Promise<Int16Array>;
}> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: raw
      ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
      : true,
  });
  const ctx = new AudioContext();
  try {
    const source = ctx.createMediaStreamSource(stream);
    // Prefer CSP-safe static AudioWorklet ('self'), fall back cleanly to ScriptProcessorNode
    if (ctx.audioWorklet && typeof AudioWorkletNode !== "undefined") {
      try {
        await ctx.audioWorklet.addModule("/pcm-worklet.js");
        const node = new AudioWorkletNode(ctx, "molchat-pcm-processor");
        let pendingTail: Int16Array[] = [];
        let stopping = false;
        node.port.onmessage = (event: MessageEvent<Int16Array>) => {
          const data = event.data;
          if (!data || data.length === 0) return;
          if (stopping) pendingTail.push(data);
          else onPcm(data);
        };
        source.connect(node);
        if (ctx.state === "suspended") await ctx.resume();
        return {
          stream,
          ctx,
          teardown: async () => {
            stopping = true;
            try {
              node.port.postMessage({ type: "flush" });
              await new Promise((r) => setTimeout(r, 35));
            } catch {
              // ignore flush race during shutdown
            }
            try {
              source.disconnect();
              node.disconnect();
            } catch {
              // ignore
            }
            stream.getTracks().forEach((track) => track.stop());
            await ctx.close().catch(() => {});
            const tail = concatInt16(pendingTail);
            pendingTail = [];
            return tail;
          },
        };
      } catch {
        // Fall through to ScriptProcessorNode fallback
      }
    }

    const resampler = new LinearResampler16k(ctx.sampleRate, 3840);
    const processor = ctx.createScriptProcessor(4096, 1, 1);
    const silentGain = ctx.createGain();
    silentGain.gain.value = 0;
    processor.onaudioprocess = (event: AudioProcessingEvent) => {
      const input = event.inputBuffer.getChannelData(0);
      const chunk = resampler.push(input);
      if (chunk && chunk.length > 0) onPcm(chunk);
    };
    source.connect(processor);
    processor.connect(silentGain);
    silentGain.connect(ctx.destination);
    if (ctx.state === "suspended") await ctx.resume();
    return {
      stream,
      ctx,
      teardown: async () => {
        try {
          source.disconnect();
          processor.disconnect();
          silentGain.disconnect();
        } catch {
          // ignore
        }
        stream.getTracks().forEach((track) => track.stop());
        await ctx.close().catch(() => {});
        return resampler.flush() ?? new Int16Array(0);
      },
    };
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    await ctx.close().catch(() => {});
    throw error;
  }
}

/**
 * Capture live 16 kHz mono Int16 PCM chunks (~240 ms each) for real-time streaming STT.
 * Automatically recovers from raw-mic silence (some Windows devices deliver zeros
 * without browser AGC/processing) by reopening with default constraints after 2 s.
 */
export async function startLiveRecording(
  onChunk: (pcm16: Int16Array) => void,
): Promise<LiveRecording> {
  let active = true;
  let peak = 0;
  let heard = 0;
  let rawMode = true;
  let switching = false;

  const handlePcm = (pcm: Int16Array) => {
    if (!active) return;
    for (let i = 0; i < pcm.length; i++) {
      const a = Math.abs(pcm[i]);
      if (a > peak) peak = a;
    }
    heard += pcm.length;
    if (rawMode && !switching && heard >= 32000 && peak < 32) {
      rawMode = false;
      switching = true;
      void graph.teardown()
        .then(() => (active ? openMicGraph(false, handlePcm) : null))
        .then((next) => {
          if (next && active) {
            graph = next;
          } else if (next) {
            void next.teardown();
          }
        })
        .catch(() => {})
        .finally(() => {
          switching = false;
        });
    }
    onChunk(pcm);
  };

  let graph = await openMicGraph(true, handlePcm);
  return {
    stop: async () => {
      if (!active) return new Int16Array(0);
      active = false;
      return graph.teardown();
    },
  };
}

/** Capture microphone audio until stop() resolves with the raw chunks (batch fallback). */
export async function startRecording(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream);
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  const chunks: Blob[] = [];
  const stopped = new Promise<Blob>((resolve) => {
    recorder.onstop = () => {
      stream.getTracks().forEach((track) => track.stop());
      resolve(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
    };
  });
  recorder.ondataavailable = (event: BlobEvent) => {
    if (event.data.size > 0) chunks.push(event.data);
  };
  try {
    recorder.start();
  } catch (error) {
    stream.getTracks().forEach((track) => track.stop());
    throw error;
  }
  return {
    stop: async () => {
      const done = stopped;
      recorder.stop();
      return done;
    },
  };
}

/** Decode any browser audio blob and re-encode it as mono 16 kHz WAV. */
export async function toWavMono16(blob: Blob): Promise<Blob> {
  const buffer = await blob.arrayBuffer();
  const context = new AudioContext();
  try {
    const decoded = await context.decodeAudioData(buffer.slice(0));
    const targetRate = 16000;
    const offline = new OfflineAudioContext(1, Math.ceil(decoded.duration * targetRate), targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);
    return new Blob([encodeWav(samples, targetRate)], { type: "audio/wav" });
  } finally {
    await context.close();
  }
}

/** Pure 16-bit PCM mono WAV encoder (header + samples, little-endian). */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const dataBytes = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);
  const writeAscii = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true); // byte rate
  view.setUint16(32, 2, true); // block align
  view.setUint16(34, 16, true); // bits per sample
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }
  return buffer;
}
