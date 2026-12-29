import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { StackInfo } from "./stacks";

// One headless Chrome, driven over the DevTools protocol with Node's built-in WebSocket (no
// third-party dependency). Each workspace gets its own browser context (its own cookies) with a
// signed-in page that stays open, so the app keeps its live state and hot reloads. A frame is a
// JPEG screenshot of that page. Pages nobody asked for in a while are closed, and Chrome quits
// when none are left.

const CHROME_PATHS = [
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Chromium.app/Contents/MacOS/Chromium",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
  "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
];
const VIEWPORT = { width: 1280, height: 800 };
const IDLE_MS = 90_000;
const COMMAND_TIMEOUT_MS = 30_000;

type Json = Record<string, unknown>;

/** A DevTools protocol connection to the browser, with flat per-page sessions. */
class Cdp {
  private nextId = 1;
  private pending = new Map<number, { resolve(v: Json): void; reject(e: Error): void; timer: ReturnType<typeof setTimeout> }>();
  private listeners = new Set<(method: string, params: Json, sessionId?: string) => void>();

  private constructor(private socket: WebSocket) {
    socket.addEventListener("message", (event) => {
      const data = JSON.parse(String(event.data)) as { id?: number; result?: Json; error?: { message: string }; method?: string; params?: Json; sessionId?: string };
      if (data.id !== undefined) {
        const call = this.pending.get(data.id);
        if (!call) return;
        this.pending.delete(data.id);
        clearTimeout(call.timer);
        if (data.error) call.reject(new Error(data.error.message));
        else call.resolve(data.result ?? {});
      } else if (data.method) {
        for (const listener of this.listeners) listener(data.method, data.params ?? {}, data.sessionId);
      }
    });
    socket.addEventListener("close", () => {
      for (const call of this.pending.values()) call.reject(new Error("Chrome closed the connection"));
      this.pending.clear();
    });
  }

  static connect(url: string): Promise<Cdp> {
    return new Promise((resolve, reject) => {
      const socket = new WebSocket(url);
      let settled = false;
      socket.addEventListener("open", () => {
        if (!settled) resolve(new Cdp(socket));
        settled = true;
      });
      socket.addEventListener("error", () => {
        if (!settled) reject(new Error("Could not connect to Chrome"));
        settled = true;
      });
    });
  }

  send<T extends Json = Json>(method: string, params: Json = {}, sessionId?: string): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`${method} timed out`));
      }, COMMAND_TIMEOUT_MS);
      this.pending.set(id, { resolve: resolve as (v: Json) => void, reject, timer });
      this.socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    });
  }

  /** Resolves when `method` fires for `sessionId`, or after `timeoutMs` regardless. */
  waitFor(method: string, sessionId: string, timeoutMs: number): Promise<void> {
    return new Promise((resolve) => {
      const done = () => {
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve();
      };
      const listener = (m: string, _p: Json, s?: string) => {
        if (m === method && s === sessionId) done();
      };
      const timer = setTimeout(done, timeoutMs);
      this.listeners.add(listener);
    });
  }

  close(): void {
    this.socket.close();
  }
}

interface Browser {
  process: ChildProcess;
  profile: string;
  cdp: Cdp;
}

interface Tab {
  origin: string;
  contextId: string;
  sessionId: string;
  frame: Uint8Array | null;
  capturedAt: number;
  lastAsked: number;
  error: string | null;
  busy: Promise<void> | null;
}

export class Capturer {
  private browser: Promise<Browser> | null = null;
  private tabs = new Map<string, Promise<Tab>>();
  private sweeper: ReturnType<typeof setInterval> | null = null;
  private settled = new Map<string, Tab>();

  status(id: string): { capturedAt: string | null; error: string | null } {
    const tab = this.settled.get(id);
    return {
      capturedAt: tab?.capturedAt ? new Date(tab.capturedAt).toISOString() : null,
      error: tab?.error ?? null,
    };
  }

  /** The newest frame for `id`, taking a fresh one if the cached one is older than `maxAgeMs`. */
  async frame(id: string, stack: StackInfo, maxAgeMs: number): Promise<Uint8Array | null> {
    const existing = this.settled.get(id);
    if (existing && existing.origin !== stack.origin) await this.close(id);
    let opening = this.tabs.get(id);
    if (!opening) {
      opening = this.open(id, stack);
      this.tabs.set(id, opening);
      opening.catch(() => this.tabs.delete(id));
    }
    const tab = await opening;
    tab.lastAsked = Date.now();
    if (tab.frame && Date.now() - tab.capturedAt < maxAgeMs) return tab.frame;
    tab.busy ??= this.shoot(tab).finally(() => {
      tab.busy = null;
    });
    await tab.busy;
    return tab.frame;
  }

  async dispose(): Promise<void> {
    if (this.sweeper) clearInterval(this.sweeper);
    this.sweeper = null;
    this.tabs.clear();
    this.settled.clear();
    await this.quit();
  }

  private async open(id: string, stack: StackInfo): Promise<Tab> {
    const { cdp } = await this.launch();
    const { browserContextId } = await cdp.send<{ browserContextId: string }>("Target.createBrowserContext", { disposeOnDetach: true });
    const { targetId } = await cdp.send<{ targetId: string }>("Target.createTarget", { url: "about:blank", browserContextId });
    const { sessionId } = await cdp.send<{ sessionId: string }>("Target.attachToTarget", { targetId, flatten: true });
    const tab: Tab = {
      origin: stack.origin,
      contextId: browserContextId,
      sessionId,
      frame: null,
      capturedAt: 0,
      lastAsked: Date.now(),
      error: null,
      busy: null,
    };
    this.settled.set(id, tab);
    try {
      await cdp.send("Page.enable", {}, sessionId);
      await cdp.send("Emulation.setDeviceMetricsOverride", { ...VIEWPORT, deviceScaleFactor: 1, mobile: false }, sessionId);
      await this.navigate(cdp, sessionId, stack.origin);
      // Sign in from inside the page, as the app's own login form does; the cookie lands in this
      // context. Then load the app again so it starts signed in.
      if (stack.admin) {
        const result = await cdp.send<{ result?: { value?: number } }>(
          "Runtime.evaluate",
          {
            expression: `fetch("/api/auth/login", { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: ${JSON.stringify(JSON.stringify({ email: stack.admin.email, password: stack.admin.password }))} }).then((r) => r.status)`,
            awaitPromise: true,
            returnByValue: true,
          },
          sessionId,
        );
        const status = result.result?.value ?? 0;
        if (status >= 400 || status === 0) tab.error = `sign-in failed (HTTP ${status})`;
        await this.navigate(cdp, sessionId, stack.origin);
      }
    } catch (error) {
      tab.error = message(error);
    }
    return tab;
  }

  private async navigate(cdp: Cdp, sessionId: string, url: string): Promise<void> {
    const loaded = cdp.waitFor("Page.loadEventFired", sessionId, 20_000);
    await cdp.send("Page.navigate", { url }, sessionId);
    await loaded;
    // Let the app fetch its data and render after the load event.
    await new Promise((resolve) => setTimeout(resolve, 2500));
  }

  private async shoot(tab: Tab): Promise<void> {
    try {
      const { cdp } = await this.launch();
      const { data } = await cdp.send<{ data: string }>("Page.captureScreenshot", { format: "jpeg", quality: 62 }, tab.sessionId);
      const bytes = Buffer.from(data, "base64");
      tab.frame = new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
      tab.capturedAt = Date.now();
      tab.error = null;
    } catch (error) {
      tab.error = message(error);
    }
  }

  private launch(): Promise<Browser> {
    if (!this.browser) {
      this.browser = this.start();
      this.browser.catch(() => {
        this.browser = null;
      });
      this.sweeper ??= setInterval(() => void this.sweep(), 20_000);
    }
    return this.browser;
  }

  private async start(): Promise<Browser> {
    const executable = CHROME_PATHS.find((path) => existsSync(path));
    if (!executable) throw new Error("No Chrome, Chromium, Edge or Brave found for screenshots");
    const profile = await mkdtemp(join(tmpdir(), "paseo-channel-"));
    const child = spawn(
      executable,
      [
        "--headless=new",
        "--remote-debugging-port=0",
        `--user-data-dir=${profile}`,
        // Local stacks use a machine CA that this throwaway profile may not trust.
        "--ignore-certificate-errors",
        "--hide-scrollbars",
        "--mute-audio",
        "--no-first-run",
        "--no-default-browser-check",
        `--window-size=${VIEWPORT.width},${VIEWPORT.height}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"] },
    );
    const url = await new Promise<string>((resolve, reject) => {
      let buffer = "";
      const timer = setTimeout(() => reject(new Error("Chrome did not start")), 20_000);
      child.stderr?.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const match = /DevTools listening on (ws:\/\/\S+)/.exec(buffer);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });
      child.once("exit", (code) => {
        clearTimeout(timer);
        reject(new Error(`Chrome exited (${code})`));
      });
    });
    child.once("exit", () => {
      this.browser = null;
      this.tabs.clear();
      this.settled.clear();
    });
    return { process: child, profile, cdp: await Cdp.connect(url) };
  }

  private async sweep(): Promise<void> {
    for (const [id, tab] of this.settled) {
      if (Date.now() - tab.lastAsked > IDLE_MS) await this.close(id);
    }
    if (this.settled.size === 0 && this.tabs.size === 0) {
      if (this.sweeper) clearInterval(this.sweeper);
      this.sweeper = null;
      await this.quit();
    }
  }

  private async close(id: string): Promise<void> {
    const tab = this.settled.get(id);
    this.settled.delete(id);
    this.tabs.delete(id);
    if (!tab || !this.browser) return;
    const { cdp } = await this.browser;
    await cdp.send("Target.disposeBrowserContext", { browserContextId: tab.contextId }).catch(() => {});
  }

  private async quit(): Promise<void> {
    const browser = this.browser;
    this.browser = null;
    if (!browser) return;
    const { process, profile, cdp } = await browser.catch(() => ({ process: null, profile: null, cdp: null }));
    cdp?.close();
    process?.kill();
    if (profile) await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

function message(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.split("\n")[0].slice(0, 200);
}
