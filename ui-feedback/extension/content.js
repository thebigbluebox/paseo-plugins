(() => {
  if (window.__paseoUiFeedback) return window.__paseoUiFeedback.cancel();

  const host = document.createElement("div");
  host.style.cssText = "all:initial;position:fixed;inset:0;z-index:2147483647;";
  const root = host.attachShadow({ mode: "closed" });
  root.innerHTML = `
    <style>
      :host { all: initial; }
      .layer { position: fixed; inset: 0; cursor: crosshair; background: rgba(0,0,0,.25); }
      .hint { position: fixed; top: 12px; left: 50%; transform: translateX(-50%); font: 13px/1.4 system-ui, sans-serif;
              color: #fff; background: rgba(20,20,20,.9); padding: 6px 12px; border-radius: 6px; pointer-events: none; }
      .sel { position: fixed; border: 2px solid #ff2d55; background: transparent; box-shadow: 0 0 0 9999px rgba(0,0,0,.35); display: none;
             pointer-events: none; box-sizing: border-box; }
      .box { position: fixed; width: 460px; box-sizing: border-box; font: 13px/1.45 system-ui, -apple-system, sans-serif;
             color: #e8e8ea; background: #1f1f21; border: 1px solid rgba(255,255,255,.10); border-radius: 12px;
             box-shadow: 0 12px 40px rgba(0,0,0,.55); display: none; cursor: auto; overflow: hidden; }
      textarea { display: block; width: 100%; box-sizing: border-box; min-height: 64px; max-height: 220px; resize: none;
                 background: transparent; color: inherit; border: 0; outline: none; padding: 12px 14px 4px; font: inherit; font-size: 14px; }
      textarea::placeholder { color: #6e6e73; }
      input.dir { display: none; width: calc(100% - 28px); margin: 2px 14px 4px; box-sizing: border-box; background: rgba(255,255,255,.05);
                  color: inherit; border: 1px solid rgba(255,255,255,.10); border-radius: 6px; padding: 4px 8px; font: inherit; font-size: 12px; outline: none; }
      .bar { display: flex; align-items: center; gap: 2px; padding: 6px 8px 8px 8px; }
      .pill { position: relative; display: inline-flex; flex: 0 1 auto; min-width: 0; align-items: center; border-radius: 6px; color: #a1a1a6; }
      .pill:hover { background: rgba(255,255,255,.06); color: #e8e8ea; }
      .pill::after { content: ""; position: absolute; right: 7px; top: 50%; width: 5px; height: 5px; margin-top: -4px;
                     border: solid currentColor; border-width: 0 1.5px 1.5px 0; transform: rotate(45deg); pointer-events: none; opacity: .7; }
      select { appearance: none; -webkit-appearance: none; background: transparent; color: inherit; border: 0; outline: none;
               font: inherit; font-size: 12px; padding: 4px 20px 4px 8px; cursor: pointer; max-width: 100%; min-width: 0; text-overflow: ellipsis; }
      select:disabled { cursor: default; opacity: .5; }
      select option { background: #1f1f21; color: #e8e8ea; }
      .spacer { flex: 1 1 0; min-width: 4px; }
      .send { width: 28px; height: 28px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center;
              background: #e8e8ea; color: #1f1f21; cursor: pointer; flex: none; }
      .send:disabled { background: rgba(255,255,255,.12); color: #6e6e73; cursor: default; }
      .send svg { width: 14px; height: 14px; }
      .mic { width: 28px; height: 28px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center;
             background: transparent; color: #a1a1a6; cursor: pointer; flex: none; margin-right: 4px; }
      .mic:hover { background: rgba(255,255,255,.06); color: #e8e8ea; }
      .mic svg { width: 15px; height: 15px; }
      /* Voice bar: replaces the bottom bar while dictating, like Paseo's composer. */
      .compose { position: relative; }
      .vbar { display: none; position: absolute; inset: 8px 8px 0 8px; align-items: center; gap: 8px; padding: 0 8px;
              border-radius: 10px; background: #e8e8ea; color: #1f1f21; }
      .box.voice .vbar { display: flex; }
      .box.voice .mic, .box.voice .send { display: none; }
      .vbtn { width: 28px; height: 28px; border-radius: 50%; border: 0; padding: 0; display: grid; place-items: center; flex: none;
              cursor: pointer; background: transparent; color: #1f1f21; }
      .vbtn:hover { background: rgba(0,0,0,.08); }
      .vbtn:disabled { opacity: .35; cursor: default; background: transparent; }
      .vbtn.primary { background: #1f1f21; color: #e8e8ea; }
      .vbtn.primary:hover { background: #000; }
      .vbtn svg { width: 15px; height: 15px; }
      .meter { flex: 1; display: flex; align-items: center; gap: 2px; height: 22px; overflow: hidden; min-width: 0; }
      .meter i { flex: 1 1 0; min-width: 2px; border-radius: 2px; background: currentColor; opacity: .75; height: 2px;
                 transition: height 60ms linear; }
      .vactions { display: flex; align-items: center; gap: 4px; flex: none; }
      .vtime { font-size: 12px; font-variant-numeric: tabular-nums; flex: none; }
      .vmsg { flex: 1; font-size: 12px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; display: none; }
      .vbar.busy .meter, .vbar.failed .meter, .vbar.failed .vtime { display: none; }
      .vbar.busy .vmsg, .vbar.failed .vmsg, .vbar.nosignal .vmsg { display: block; }
      .vbar.nosignal .meter { display: none; }
      .spin { width: 15px; height: 15px; animation: spin .9s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .status { display: none; padding: 0 14px 8px; font-size: 12px; color: #ff6961; }
      .toast { position: fixed; bottom: 20px; right: 20px; max-width: 380px; font: 13px/1.4 system-ui, sans-serif; color: #fff;
               background: #1c1c1e; border-left: 4px solid #30d158; padding: 10px 14px; border-radius: 6px; box-shadow: 0 8px 30px rgba(0,0,0,.4); }
      .toast.err { border-left-color: #ff453a; }
    </style>
    <div class="layer"></div>
    <div class="hint">Drag to select the problem area (or click an element) · Esc to cancel</div>
    <div class="sel"></div>
    <div class="box">
      <div class="compose">
      <textarea rows="3" placeholder="What's wrong here?"></textarea>
      <div class="vbar">
        <button class="vbtn vcancel" title="Cancel (Esc)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        <div class="meter"></div>
        <span class="vmsg"></span>
        <span class="vtime">0:00</span>
        <span class="vactions"></span>
      </div>
      </div>
      <input class="dir" placeholder="/path/to/repo" spellcheck="false" />
      <div class="bar">
        <span class="pill" title="Project"><select class="project"><option>Loading…</option></select></span>
        <span class="pill" title="Model"><select class="model"></select></span>
        <span class="pill" title="Reasoning"><select class="thinking"></select></span>
        <span class="pill" title="Permission mode"><select class="mode"></select></span>
        <span class="spacer"></span>
        <button class="mic" title="Dictate (⌘D)">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 10a7 7 0 0 0 14 0M12 17v5"/></svg>
        </button>
        <button class="send" title="Send (↵) · new line (⇧↵) · cancel (Esc)" disabled>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>
        </button>
      </div>
      <div class="status"></div>
    </div>`;
  const $ = (s) => root.querySelector(s);
  const layer = $(".layer"), hint = $(".hint"), sel = $(".sel"), box = $(".box"), ta = $("textarea"), sendBtn = $(".send");
  const projectSel = $(".project"), dirInput = $(".dir"), modelSel = $(".model"), thinkingSel = $(".thinking"), modeSel = $(".mode"), status = $(".status");
  const micBtn = $(".mic"), vbar = $(".vbar"), meter = $(".meter"), vtime = $(".vtime"), vmsg = $(".vmsg"), vactions = $(".vactions"), vcancel = $(".vcancel");
  const showError = (msg) => { status.textContent = msg; status.style.display = "block"; };
  const autosize = () => { ta.style.height = "auto"; ta.style.height = Math.min(ta.scrollHeight, 220) + "px"; };
  // Native selects size to their longest option; size each to the chosen one.
  const measure = document.createElement("canvas").getContext("2d");
  const fit = (sel) => {
    measure.font = getComputedStyle(sel).font;
    const label = sel.selectedOptions[0]?.textContent ?? "";
    sel.style.width = Math.ceil(measure.measureText(label).width) + 30 + "px";
  };
  const fitAll = () => [projectSel, modelSel, thinkingSel, modeSel].forEach(fit);
  for (const sel of [projectSel, modelSel, thinkingSel, modeSel]) sel.addEventListener("change", fitAll);
  ta.addEventListener("input", () => { autosize(); sendBtn.disabled = !ta.value.trim(); });
  document.documentElement.appendChild(host);

  let start = null, rect = null;

  const cleanup = () => {
    if (typeof cancelVoice === "function") cancelVoice();
    removeEventListener("keydown", onKey, true);
    unshield();
    chrome.runtime.onMessage.removeListener(onLevel);
    host.remove();
    delete window.__paseoUiFeedback;
  };
  window.__paseoUiFeedback = { cancel: cleanup };

  function onKey(e) {
    const boxOpen = box.style.display === "block";
    if (e.key === "Escape" && voice !== "idle" && voice !== "busy") { e.preventDefault(); e.stopPropagation(); cancelVoice(); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); cleanup(); }
    else if (boxOpen && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "d") { e.preventDefault(); e.stopPropagation(); toggleVoice(); }
    else if (e.key === "Enter" && e.shiftKey && voice === "rec") {
      // Shift+Enter while dictating: insert the transcript to review, don't send.
      e.preventDefault();
      e.stopPropagation();
      stopVoice(false);
    }
    else if (e.key === "Enter" && !e.shiftKey && !e.isComposing && box.style.display === "block") {
      e.preventDefault();
      e.stopPropagation();
      submit();
    }
  }
  addEventListener("keydown", onKey, true);

  // Our UI lives in a closed shadow root, so to the page a keystroke in our
  // textarea looks like it came from a plain <div>. Site shortcuts that skip
  // inputs (e.g. Space to open a sidebar, hold-Space for voice) would fire
  // while typing. Swallow key events from our UI before page listeners see
  // them. Registered after onKey, so our own handling still runs; typing is a
  // default action, so it's unaffected.
  const KEY_EVENTS = ["keydown", "keyup", "keypress"];
  const shield = (e) => { if (e.composedPath().includes(host)) e.stopImmediatePropagation(); };
  for (const t of KEY_EVENTS) addEventListener(t, shield, true);
  const unshield = () => { for (const t of KEY_EVENTS) removeEventListener(t, shield, true); };

  const draw = (r) => Object.assign(sel.style, { display: "block", left: r.x + "px", top: r.y + "px", width: r.width + "px", height: r.height + "px" });
  const toRect = (a, b) => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), width: Math.abs(a.x - b.x), height: Math.abs(a.y - b.y) });

  // Pointer capture keeps move/up events on the layer for the whole drag,
  // whatever is under the cursor.
  layer.addEventListener("pointerdown", (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    layer.setPointerCapture(e.pointerId);
    box.style.display = "none"; // clicking outside the comment box starts a new selection
    start = { x: e.clientX, y: e.clientY };
    hint.style.display = "none";
    layer.style.background = "transparent";
    draw({ ...start, width: 0, height: 0 });
  });
  layer.addEventListener("pointermove", (e) => { if (start) draw(toRect(start, { x: e.clientX, y: e.clientY })); });
  layer.addEventListener("pointerup", (e) => {
    if (!start) return;
    layer.releasePointerCapture(e.pointerId);
    rect = toRect(start, { x: e.clientX, y: e.clientY });
    start = null;
    if (rect.width < 6 || rect.height < 6) {
      // Treat a click as "this element".
      host.style.display = "none";
      const el = document.elementFromPoint(e.clientX, e.clientY);
      host.style.display = "";
      if (!el) return;
      const b = el.getBoundingClientRect();
      rect = { x: b.x, y: b.y, width: b.width, height: b.height };
      draw(rect);
    }
    showBox();
  });

  function showBox() {
    box.style.visibility = "hidden";
    box.style.display = "block";
    const w = box.offsetWidth, h = box.offsetHeight, gap = 10, m = 8;
    const left = Math.min(Math.max(m, rect.x), innerWidth - w - m);
    let top;
    if (rect.y + rect.height + gap + h <= innerHeight - m) top = rect.y + rect.height + gap;  // below
    else if (rect.y - gap - h >= m) top = rect.y - gap - h;                                      // above
    else top = Math.min(Math.max(m, rect.y + rect.height - h - gap), innerHeight - h - m);       // inside, bottom
    Object.assign(box.style, { left: left + "px", top: top + "px", visibility: "" });
    fitAll();
    ta.focus();
  }


  sendBtn.addEventListener("click", submit);

  // ---- voice (Paseo dictation, ⌘D) -----------------------------------------
  // States mirror Paseo's composer: idle → rec → busy → idle, or → failed
  // (retry / discard). ⌘D or ✓ inserts, ↵ or ↑ inserts and sends, Esc cancels.

  const SVG = {
    check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
    up: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5 12l7-7 7 7"/></svg>`,
    retry: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M21 12a9 9 0 0 1-15 6.7L3 16M3 21v-5h5"/></svg>`,
    spin: `<svg class="spin" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><path d="M12 3a9 9 0 1 0 9 9"/></svg>`,
  };
  const BARS = 56;
  meter.innerHTML = "<i></i>".repeat(BARS);
  const bars = [...meter.children];
  const levels = new Array(BARS).fill(0);

  let voice = "idle"; // idle | rec | busy | failed
  let tick = null, t0 = 0;
  const vbtn = (cls, title, svg, onClick) => {
    const b = document.createElement("button");
    b.className = `vbtn ${cls}`;
    b.title = title;
    b.innerHTML = svg;
    b.addEventListener("click", onClick);
    return b;
  };

  function setVoice(state, message = "") {
    voice = state;
    box.classList.toggle("voice", state !== "idle");
    vbar.className = `vbar ${state}`;
    vmsg.textContent = message;
    vcancel.disabled = state === "busy";
    vcancel.title = state === "failed" ? "Discard recording" : "Cancel (Esc)";
    clearInterval(tick);
    if (state === "rec") {
      ta.blur();
      t0 = Date.now();
      levels.fill(0);
      bars.forEach((b) => (b.style.height = "2px"));
      lastLevelAt = 0;
      const show = () => {
        const s = Math.floor((Date.now() - t0) / 1000);
        vtime.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
        if (!lastLevelAt && Date.now() - t0 > 1500 && !vmsg.textContent) {
          vmsg.textContent = "No mic signal. Reload the extension, or check the mic input.";
          vbar.classList.add("nosignal");
        }
      };
      show();
      tick = setInterval(show, 250);
      vactions.replaceChildren(
        vbtn("", "Insert to review (⌘D or ⇧↵)", SVG.check, () => stopVoice(false)),
        vbtn("primary", "Insert and send (↵)", SVG.up, () => stopVoice(true)),
      );
    } else if (state === "busy") {
      vactions.replaceChildren(Object.assign(document.createElement("span"), { className: "vbtn", innerHTML: SVG.spin }));
    } else if (state === "failed") {
      vactions.replaceChildren(vbtn("primary", "Retry", SVG.retry, retryVoice));
    } else {
      vactions.replaceChildren();
      ta.focus();
    }
  }

  // Live mic level from the offscreen recorder (relayed by the background).
  // RMS → dB, mapped so silence (≈ -60 dB) is flat and normal speech
  // (≈ -35…-15 dB) fills most of the height.
  const toHeight = (rms) => Math.max(0, Math.min(1, (20 * Math.log10(Math.max(rms, 1e-6)) + 60) / 45));
  let lastLevelAt = 0;
  const onLevel = (msg) => {
    if (msg?.type !== "ui-feedback:level" || voice !== "rec") return;
    lastLevelAt = Date.now();
    if (vmsg.textContent) { vmsg.textContent = ""; vbar.classList.remove("nosignal"); }
    levels.shift();
    levels.push(toHeight(msg.level));
    bars.forEach((b, i) => (b.style.height = `${Math.max(2, Math.round(levels[i] * 22))}px`));
  };
  chrome.runtime.onMessage.addListener(onLevel);

  const ask = async (type) => {
    const res = await chrome.runtime.sendMessage({ type });
    if (!res) throw new Error("the extension's background script didn't answer. Reload the extension in chrome://extensions, then this tab.");
    if (!res.ok) throw new Error(res.error);
    return res;
  };

  function insertText(text) {
    if (!text) return;
    const { selectionStart: a, selectionEnd: b, value } = ta;
    const before = value.slice(0, a), after = value.slice(b);
    const pad = before && !/\s$/.test(before) ? " " : "";
    ta.value = before + pad + text + after;
    const pos = (before + pad + text).length;
    ta.setSelectionRange(pos, pos);
    ta.dispatchEvent(new Event("input"));
  }

  async function startVoice() {
    if (voice !== "idle") return;
    status.style.display = "none";
    setVoice("rec");
    try {
      await ask("ui-feedback:voice-start");
    } catch (err) {
      setVoice("idle");
      showError(err.message);
    }
  }

  async function transcribeWith(type, andSend) {
    setVoice("busy", "Transcribing…");
    try {
      const { text } = await ask(type);
      setVoice("idle");
      insertText(text);
      // Only send when the dictation produced words; an empty transcript just
      // returns to editing.
      if (andSend && text?.trim()) submit();
    } catch (err) {
      setVoice("failed", `Couldn't transcribe: ${err.message}`);
    }
  }

  const stopVoice = (andSend) => (voice === "rec" ? transcribeWith("ui-feedback:voice-stop", andSend) : Promise.resolve());
  const retryVoice = () => transcribeWith("ui-feedback:voice-retry", false);

  function cancelVoice() {
    if (voice === "rec") chrome.runtime.sendMessage({ type: "ui-feedback:voice-cancel" }).catch(() => {});
    if (voice !== "idle") setVoice("idle");
  }
  vcancel.addEventListener("click", cancelVoice);

  const toggleVoice = () => (voice === "rec" ? stopVoice(false) : voice === "idle" ? startVoice() : null);
  micBtn.addEventListener("click", toggleVoice);

  // ---- project / model / reasoning ----------------------------------------

  const OTHER = "__other__";
  let models = [];
  let modes = {};
  const opt = (value, label, selected) => Object.assign(document.createElement("option"), { value, textContent: label, selected });

  function fillThinking(wanted) {
    const m = models.find((x) => x.id === modelSel.value);
    const opts = m?.thinkingOptions ?? [];
    thinkingSel.replaceChildren(...(opts.length ? opts.map((t) => opt(t.id, t.label, false)) : [opt("", "Default", true)]));
    thinkingSel.disabled = !opts.length;
    const pick = opts.find((t) => t.id === wanted) ?? opts.find((t) => t.id === m?.defaultThinkingOptionId);
    if (pick) thinkingSel.value = pick.id;
  }

  function fillModes(wanted) {
    const provider = models.find((x) => x.id === modelSel.value)?.provider;
    const pm = modes[provider];
    const list = pm?.modes ?? [];
    modeSel.replaceChildren(...(list.length ? list.map((m) => Object.assign(opt(m.id, m.label, false), { title: m.description ?? "" })) : [opt("", "Default mode", true)]));
    modeSel.disabled = !list.length;
    const pick = list.find((m) => m.id === wanted) ?? list.find((m) => m.id === pm?.defaultModeId);
    if (pick) modeSel.value = pick.id;
  }

  const optionsReady = chrome.runtime.sendMessage({ type: "ui-feedback:options" }).then((res) => {
    if (!res?.ok) throw new Error(res?.error ?? "no response from extension");
    const prefs = res.prefs ?? {};
    projectSel.replaceChildren(
      ...res.projects.map((p) => Object.assign(opt(p.path, p.name, false), { title: p.path })),
      opt(OTHER, "Other directory…", false),
    );
    if (res.projects.some((p) => p.path === prefs.repo)) projectSel.value = prefs.repo;
    else if (prefs.repo) { projectSel.value = OTHER; dirInput.value = prefs.repo; }
    else if (!res.projects.length) projectSel.value = OTHER;
    dirInput.style.display = projectSel.value === OTHER ? "block" : "none";
    projectSel._projects = res.projects;

    models = res.models;
    modelSel.replaceChildren(...models.map((m) => opt(m.id, m.label, false)));
    modelSel.value = (models.find((m) => m.id === prefs.model) ?? models.find((m) => m.isDefault) ?? models[0])?.id ?? "";
    modes = res.modes ?? {};
    fillThinking(prefs.thinkingOptionId);
    fillModes(prefs.modeId);
    fitAll();
  }).catch((err) => {
    projectSel.replaceChildren(opt(OTHER, "Other directory…", true));
    dirInput.style.display = "block";
    showError(`Couldn't load projects and models: ${err.message}`);
  });

  projectSel.addEventListener("change", () => {
    dirInput.style.display = projectSel.value === OTHER ? "block" : "none";
    if (projectSel.value === OTHER) dirInput.focus();
  });
  modelSel.addEventListener("change", () => { fillThinking(thinkingSel.value); fillModes(modeSel.value); fitAll(); });

  // ---- page context ---------------------------------------------------------

  function enclosingElement(r) {
    host.style.display = "none";
    const pts = [[r.x + 2, r.y + 2], [r.x + r.width - 2, r.y + 2], [r.x + 2, r.y + r.height - 2],
                 [r.x + r.width - 2, r.y + r.height - 2], [r.x + r.width / 2, r.y + r.height / 2]];
    const els = pts.map(([x, y]) => document.elementFromPoint(x, y)).filter(Boolean);
    host.style.display = "";
    if (!els.length) return null;
    let anc = els[0];
    while (anc && !els.every((e) => anc.contains(e))) anc = anc.parentElement;
    return anc;
  }

  function cssPath(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1 && e !== document.documentElement; e = e.parentElement) {
      if (e.id && !/\d{3,}|:/.test(e.id)) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
      const tid = e.getAttribute("data-testid");
      if (tid) { parts.unshift(`[data-testid="${CSS.escape(tid)}"]`); break; }
      let part = e.localName;
      const parent = e.parentElement;
      if (parent) {
        const same = [...parent.children].filter((c) => c.localName === e.localName);
        if (same.length > 1) part += `:nth-of-type(${same.indexOf(e) + 1})`;
      }
      parts.unshift(part);
    }
    return parts.join(" > ");
  }

  const squash = (t, n) => {
    const x = (t ?? "").replace(/\s+/g, " ").trim();
    return x.length > n ? x.slice(0, n - 1) + "…" : x;
  };

  // data-testid elements that sit mostly inside the selection: the most
  // greppable pointers back to the code.
  function testIdsInRegion(r) {
    const out = [];
    for (const e of document.querySelectorAll("[data-testid]")) {
      const b = e.getBoundingClientRect();
      const area = b.width * b.height;
      if (!area) continue;
      const ix = Math.max(0, Math.min(b.right, r.x + r.width) - Math.max(b.left, r.x));
      const iy = Math.max(0, Math.min(b.bottom, r.y + r.height) - Math.max(b.top, r.y));
      if ((ix * iy) / area < 0.6) continue;
      out.push({ id: e.getAttribute("data-testid"), text: squash(e.innerText, 80) });
      if (out.length >= 30) break;
    }
    return out;
  }

  function context(r) {
    const el = enclosingElement(r);
    const containerTestIds = [];
    for (let e = el; e; e = e.parentElement) {
      const t = e.getAttribute?.("data-testid");
      if (t) containerTestIds.push(t);
    }
    // Only describe the enclosing element when it is close to the selection;
    // a page-wide wrapper is noise.
    const b = el?.getBoundingClientRect();
    const tight = b && b.width * b.height <= 2.5 * r.width * r.height;
    const html = tight ? squash(el.outerHTML, 1500) : undefined;
    return {
      selector: el ? cssPath(el) : undefined,
      tight: !!tight,
      containerTestIds: containerTestIds.slice(0, 6),
      inside: testIdsInRegion(r),
      text: tight ? squash(el.innerText, 300) : undefined,
      html,
    };
  }

  // ---- submit ---------------------------------------------------------------

  async function submit() {
    if (voice === "rec") return stopVoice(true);
    if (voice !== "idle") return;
    const comment = ta.value.trim();
    if (!comment || !rect) { ta.focus(); return; }
    await optionsReady;
    const repo = projectSel.value === OTHER ? dirInput.value.trim() : projectSel.value;
    if (!repo) { dirInput.style.display = "block"; dirInput.focus(); return; }
    if (!modelSel.value) { showError("No model available"); return; }
    const project = (projectSel._projects ?? []).find((p) => p.path === repo);
    sendBtn.disabled = true;
    const payload = {
      repo,
      projectId: project?.id,
      model: modelSel.value,
      thinkingOptionId: thinkingSel.disabled ? undefined : thinkingSel.value,
      modeId: modeSel.disabled ? undefined : modeSel.value,
      url: location.href,
      pageTitle: document.title,
      comment,
      rect,
      viewport: {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
        colorScheme: matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light",
      },
      element: context(rect),
    };
    // Hide our UI and let the page repaint before the screenshot.
    host.style.display = "none";
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    let res;
    try {
      res = await chrome.runtime.sendMessage({ type: "ui-feedback:submit", payload });
    } catch (err) {
      res = { ok: false, error: String(err.message ?? err) };
    }
    removeEventListener("keydown", onKey, true);
    unshield();
    for (const n of [layer, hint, sel, box]) n.remove();
    host.style.cssText = "all:initial;position:fixed;z-index:2147483647;";
    host.style.display = "";
    toast(res?.ok ? `Workspace started: “${res.title}” on ${res.branch}` : `Failed: ${res?.error ?? "no response"}`, !res?.ok);
  }

  function toast(text, isErr) {
    const t = document.createElement("div");
    t.className = "toast" + (isErr ? " err" : "");
    t.textContent = text;
    root.appendChild(t);
    setTimeout(cleanup, isErr ? 8000 : 4000);
  }
})();
