const HOST = "com.paseo.ui_feedback";

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id) return;
  try {
    await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ["content.js"] });
  } catch (err) {
    console.warn("Cannot inject on this page:", err);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  const handlers = {
    "ui-feedback:submit": submit,
    "ui-feedback:options": options,
    "ui-feedback:voice-start": voiceStart,
    "ui-feedback:voice-stop": voiceStop,
    "ui-feedback:voice-cancel": voiceCancel,
    "ui-feedback:voice-retry": voiceRetry,
  };
  // Mic levels from the offscreen recorder → the tab showing the voice bar.
  if (msg?.type === "ui-feedback:level") {
    if (voiceTabId != null) chrome.tabs.sendMessage(voiceTabId, msg).catch(() => {});
    return;
  }
  const handler = handlers[msg?.type];
  if (!handler) return;
  handler(msg.payload, sender.tab)
    .then((result) => sendResponse({ ok: true, ...result }))
    .catch((err) => sendResponse({ ok: false, error: String(err.message ?? err) }));
  return true; // async response
});

// Chrome starts the native host (host/host.mjs) for each message.
async function native(type, payload) {
  let res;
  try {
    res = await chrome.runtime.sendNativeMessage(HOST, { type, payload });
  } catch (err) {
    const msg = String(err.message ?? err);
    throw new Error(/not found|forbidden/i.test(msg) ? `Native host not installed: run ./install.sh (${msg})` : msg);
  }
  if (!res?.ok) throw new Error(res?.error ?? "no response from native host");
  return res;
}

// ---- Voice ------------------------------------------------------------------
// The mic lives in an offscreen extension document, so permission is granted
// once to the extension instead of once per site.

async function ensureOffscreen() {
  if (await chrome.offscreen.hasDocument()) return;
  await chrome.offscreen.createDocument({
    url: "offscreen.html",
    reasons: ["USER_MEDIA"],
    justification: "Record voice prompts for UI feedback",
  });
}

async function offscreen(action) {
  await ensureOffscreen();
  const res = await chrome.runtime.sendMessage({ target: "offscreen", action });
  if (!res?.ok) {
    if (res?.error === "mic-permission") {
      await chrome.tabs.create({ url: chrome.runtime.getURL("mic.html") });
      throw new Error("Allow the microphone in the tab that just opened, then try again.");
    }
    throw new Error(res?.error ?? "recorder did not respond");
  }
  return res;
}

let voiceTabId = null;
let lastPcm = null; // kept so a failed transcription can be retried

async function voiceStart(_payload, tab) {
  voiceTabId = tab?.id ?? null;
  return offscreen("start");
}
async function voiceCancel() {
  voiceTabId = null;
  return offscreen("cancel");
}
async function voiceStop() {
  voiceTabId = null;
  const { pcm, seconds } = await offscreen("stop");
  if (!pcm || seconds < 0.3) return { text: "" };
  lastPcm = pcm;
  const { text } = await native("transcribe", { pcm });
  lastPcm = null;
  return { text };
}
async function voiceRetry() {
  if (!lastPcm) throw new Error("nothing to retry");
  const { text } = await native("transcribe", { pcm: lastPcm });
  lastPcm = null;
  return { text };
}

const prefsKey = (url) => `prefs:${new URL(url).host}`;

// Projects + models from the daemon, plus the last choices used on this site
// (falling back to the last choices used anywhere).
async function options(_payload, tab) {
  const body = await native("options");
  const key = prefsKey(tab.url);
  const stored = await chrome.storage.local.get([key, "prefs:last"]);
  return { projects: body.projects, models: body.models, modes: body.modes, prefs: stored[key] ?? stored["prefs:last"] ?? null };
}

async function submit(payload, tab) {
  const prefs = { repo: payload.repo, projectId: payload.projectId, model: payload.model, thinkingOptionId: payload.thinkingOptionId, modeId: payload.modeId };
  await chrome.storage.local.set({ [prefsKey(tab.url)]: prefs, "prefs:last": prefs });

  // The content script has already hidden its overlay before asking us.
  const fullDataUrl = await chrome.tabs.captureVisibleTab(tab.windowId, { format: "png" });
  const { crop, full } = await cropAndOutline(fullDataUrl, payload.rect, payload.viewport.width);
  const components = await reactComponents(tab.id, payload.element?.selector);

  return native("feedback", { ...payload, element: { ...payload.element, components }, crop, full });
}

// captureVisibleTab returns device pixels (DPR × zoom). Derive the scale from
// the bitmap itself rather than trusting devicePixelRatio.
async function cropAndOutline(dataUrl, rect, viewportWidth) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const s = bitmap.width / viewportWidth;
  const sx = Math.max(0, Math.round(rect.x * s));
  const sy = Math.max(0, Math.round(rect.y * s));
  const sw = Math.min(bitmap.width - sx, Math.round(rect.width * s));
  const sh = Math.min(bitmap.height - sy, Math.round(rect.height * s));

  const cropCanvas = new OffscreenCanvas(sw, sh);
  cropCanvas.getContext("2d").drawImage(bitmap, sx, sy, sw, sh, 0, 0, sw, sh);

  const fullCanvas = new OffscreenCanvas(bitmap.width, bitmap.height);
  const ctx = fullCanvas.getContext("2d");
  ctx.drawImage(bitmap, 0, 0);
  ctx.strokeStyle = "#ff2d55";
  ctx.lineWidth = Math.max(2, Math.round(3 * s));
  ctx.strokeRect(sx, sy, sw, sh);

  return { crop: await toDataUrl(cropCanvas), full: await toDataUrl(fullCanvas) };
}

async function toDataUrl(canvas) {
  const blob = await canvas.convertToBlob({ type: "image/png" });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let bin = "";
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:image/png;base64,${btoa(bin)}`;
}

// React fibers live on DOM nodes as page-world expandos, invisible to the
// isolated content script, so read them in the MAIN world.
async function reactComponents(tabId, selector) {
  if (!selector) return [];
  try {
    const [{ result }] = await chrome.scripting.executeScript({
      target: { tabId },
      world: "MAIN",
      args: [selector],
      func: (sel) => {
        const el = document.querySelector(sel);
        if (!el) return [];
        const key = Object.keys(el).find((k) => k.startsWith("__reactFiber$") || k.startsWith("__reactInternalInstance$"));
        const names = [];
        for (let f = key ? el[key] : null; f && names.length < 12; f = f.return) {
          const t = f.type;
          const name = typeof t === "function" ? t.displayName || t.name : t && typeof t === "object" ? t.displayName || t.render?.displayName || t.render?.name : null;
          // Production builds minify names to things like "rx" or "YCt"; keep only real ones.
          if (name && /^[A-Z][A-Za-z0-9]{3,}$/.test(name) && !/^(Anonymous|Fragment)$/.test(name) && !names.includes(name)) names.push(name);
        }
        return names;
      },
    });
    return result ?? [];
  } catch {
    return [];
  }
}
