/* Voice activity: one analyser per stream, read ten times a second. */
let ctx: AudioContext | null = null;
const watchers = new Map<string, { source: MediaStreamAudioSourceNode; analyser: AnalyserNode; buf: Float32Array<ArrayBuffer>; on: boolean; lastLoud: number }>();
let timer: ReturnType<typeof setInterval> | null = null;
let listener: ((id: string, speaking: boolean) => void) | null = null;

export function onSpeaking(fn: (id: string, speaking: boolean) => void) {
  listener = fn;
}

export function watchStream(id: string, stream: MediaStream) {
  unwatch(id);
  if (!stream.getAudioTracks().length) return;
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume().catch(() => {});
  const source = ctx.createMediaStreamSource(stream);
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 512;
  source.connect(analyser);
  watchers.set(id, { source, analyser, buf: new Float32Array(analyser.fftSize), on: false, lastLoud: 0 });
  timer ??= setInterval(sample, 100);
}

export function unwatch(id: string) {
  const w = watchers.get(id);
  if (!w) return;
  w.source.disconnect();
  watchers.delete(id);
  if (w.on) listener?.(id, false);
  if (!watchers.size && timer) {
    clearInterval(timer);
    timer = null;
  }
}

function sample() {
  const now = performance.now();
  for (const [id, w] of watchers) {
    w.analyser.getFloatTimeDomainData(w.buf);
    let sum = 0;
    for (const v of w.buf) sum += v * v;
    const rms = Math.sqrt(sum / w.buf.length);
    if (rms > 0.018) w.lastLoud = now;
    const on = now - w.lastLoud < 350;
    if (on !== w.on) {
      w.on = on;
      listener?.(id, on);
    }
  }
}
