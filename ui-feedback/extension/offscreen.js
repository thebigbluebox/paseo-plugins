// Hidden extension page that owns the microphone, so the permission belongs to
// the extension rather than to every site you report on. Records 16 kHz mono
// 16-bit PCM, the format Paseo's dictation expects.
let rec = null;

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (msg?.target !== "offscreen") return;
  const run = { start, stop, cancel }[msg.action];
  if (!run) return;
  run()
    .then((r) => sendResponse({ ok: true, ...r }))
    .catch((err) => sendResponse({ ok: false, error: err.name === "NotAllowedError" ? "mic-permission" : String(err.message ?? err) }));
  return true;
});

async function start() {
  if (rec) return {};
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true },
  });
  const ctx = new AudioContext({ sampleRate: 16000 });
  const source = ctx.createMediaStreamSource(stream);
  const proc = ctx.createScriptProcessor(1024, 1, 1); // ~64 ms: smooth enough for the level meter
  const chunks = [];
  proc.onaudioprocess = (e) => {
    const f = e.inputBuffer.getChannelData(0);
    const out = new Int16Array(f.length);
    let sum = 0;
    for (let i = 0; i < f.length; i++) {
      const v = Math.max(-1, Math.min(1, f[i]));
      out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      sum += v * v;
    }
    chunks.push(out);
    chrome.runtime.sendMessage({ type: "ui-feedback:level", level: Math.sqrt(sum / f.length) }).catch(() => {});
  };
  source.connect(proc);
  proc.connect(ctx.destination);
  rec = { stream, ctx, proc, chunks };
  return {};
}

async function teardown() {
  const r = rec;
  rec = null;
  if (!r) return null;
  r.proc.disconnect();
  r.stream.getTracks().forEach((t) => t.stop());
  await r.ctx.close();
  return r;
}

async function stop() {
  const r = await teardown();
  if (!r) return { pcm: "" };
  const total = r.chunks.reduce((n, c) => n + c.length, 0);
  const all = new Int16Array(total);
  let o = 0;
  for (const c of r.chunks) {
    all.set(c, o);
    o += c.length;
  }
  const bytes = new Uint8Array(all.buffer);
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { pcm: btoa(bin), seconds: total / 16000 };
}

async function cancel() {
  await teardown();
  return {};
}
