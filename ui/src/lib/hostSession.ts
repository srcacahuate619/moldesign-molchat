/**
 * Host session handshake (§15.2): when embedded in MolDesign, the desktop
 * passes our session token via postMessage (never via URL) after we announce
 * readiness. Inbound we accept exactly one message shape, from loopback
 * origins only; anything else is ignored. Standalone (no parent frame):
 * announcing is a no-op and nobody ever answers.
 */

export const READY_ENVELOPE = "molchat-ui-ready";
export const SESSION_ENVELOPE = "molchat-host-session";
export const RECONNECT_ENVELOPE = "molchat-ui-reconnect";
export const DISCONNECTED_ENVELOPE = "molchat-ui-disconnected";

type PostTarget = {
  postMessage: (data: unknown, origin: string) => void;
};

type ListenScope = {
  addEventListener: (
    type: string,
    listener: (event: { origin: string; data: unknown; source: unknown }) => void,
  ) => void;
  removeEventListener: (
    type: string,
    listener: (event: { origin: string; data: unknown; source: unknown }) => void,
  ) => void;
};

export function isLoopbackOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return (
      (url.protocol === "http:" || url.protocol === "https:") &&
      (url.hostname === "127.0.0.1" ||
        url.hostname === "localhost" ||
        url.hostname === "::1" ||
        url.hostname === "[::1]")
    );
  } catch {
    return false;
  }
}

/** Tauri's own origin in installed builds (Windows WebView2 and Linux/macOS WebKit), plus loopback for development. */
export function isTrustedHostOrigin(origin: string): boolean {
  if (isLoopbackOrigin(origin)) return true;
  return (
    origin === "http://tauri.localhost" ||
    origin === "https://tauri.localhost" ||
    origin === "tauri://localhost"
  );
}

export type ExecutionMode = "review" | "assisted" | "turbo";

export function isSessionMessage(
  value: unknown,
): value is {
  type: string;
  token: string;
  locale?: "es" | "en";
  theme?: "dark" | "light";
  execution_mode?: ExecutionMode;
} {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  if (record["type"] !== SESSION_ENVELOPE) return false;
  if (typeof record["token"] !== "string" || record["token"].length === 0)
    return false;
  if (
    Object.keys(record).some(
      (key) => !["type", "token", "locale", "theme", "execution_mode"].includes(key),
    )
  )
    return false;
  if ("locale" in record && record["locale"] !== "es" && record["locale"] !== "en") return false;
  if ("theme" in record && record["theme"] !== "dark" && record["theme"] !== "light") return false;
  if (
    "execution_mode" in record &&
    record["execution_mode"] !== "review" &&
    record["execution_mode"] !== "assisted" &&
    record["execution_mode"] !== "turbo"
  )
    return false;
  return true;
}

export function requestHostExecutionMode(
  mode: ExecutionMode,
  target: PostTarget | null = null,
): boolean {
  const parent = target ?? (typeof window !== "undefined" ? window.parent : null);
  if (!parent || (typeof window !== "undefined" && parent === window)) {
    return false;
  }
  parent.postMessage({ type: "molchat-host-message", kind: "set_execution_mode", mode }, "*");
  return true;
}

function randomRequestId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Synchronize the user's microphone permission choice with the desktop host
 * (Windows WebView2 / Linux WebKitGTK) so the native WebView permission handler
 * enforces the same allow/deny state as MolChat Settings and the server.
 */
export function syncHostVoicePermission(
  enabled: boolean,
  target: PostTarget | null = null,
  scope: ListenScope | null = null,
  timeoutMs = 800,
): Promise<boolean> {
  const parent = target ?? (typeof window !== "undefined" ? window.parent : null);
  if (!parent || (typeof window !== "undefined" && parent === window)) {
    return Promise.resolve(false);
  }
  const listenerScope = scope ?? (typeof window !== "undefined" ? window : null);
  const requestId = randomRequestId();
  const state = enabled ? "allowed" : "denied";
  if (!listenerScope) {
    parent.postMessage(
      { type: "molchat-host-message", kind: "set_voice_permission", request_id: requestId, state },
      "*",
    );
    return Promise.resolve(true);
  }
  return new Promise((resolve) => {
    let done = false;
    const finish = (acked: boolean) => {
      if (done) return;
      done = true;
      globalThis.clearTimeout(timer);
      listenerScope.removeEventListener("message", onMessage);
      resolve(acked);
    };
    const onMessage = (event: { origin: string; data: unknown; source: unknown }) => {
      if (event.source !== parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data as Record<string, unknown> | null;
      if (data && data.type === "molchat-voice-permission-result" && data.request_id === requestId) {
        finish(true);
      }
    };
    const timer = globalThis.setTimeout(() => finish(false), timeoutMs);
    listenerScope.addEventListener("message", onMessage);
    parent.postMessage(
      { type: "molchat-host-message", kind: "set_voice_permission", request_id: requestId, state },
      "*",
    );
  });
}

export function isEmbeddedInHost(): boolean {
  return typeof window !== "undefined" && window.parent !== null && window.parent !== window;
}

export function notifyHostDisconnected(target: PostTarget | null = null): boolean {
  const parent = target ?? (typeof window !== "undefined" ? window.parent : null);
  if (!parent || (typeof window !== "undefined" && parent === window)) {
    return false;
  }
  parent.postMessage({ type: DISCONNECTED_ENVELOPE }, "*");
  return true;
}

export function requestHostReconnect(target: PostTarget | null = null): boolean {
  const parent = target ?? (typeof window !== "undefined" ? window.parent : null);
  if (!parent || (typeof window !== "undefined" && parent === window)) {
    return false;
  }
  parent.postMessage({ type: RECONNECT_ENVELOPE }, "*");
  return true;
}

/**
 * Announce readiness to the embedding host.
 * Returns false when unhosted (standalone demo: no parent frame).
 */
export function announceReady(target: PostTarget | null = null): boolean {
  const parent =
    target ?? (typeof window !== "undefined" ? window.parent : null);
  if (!parent || (typeof window !== "undefined" && parent === window)) {
    return false;
  }
  parent.postMessage({ type: READY_ENVELOPE }, "*");
  return true;
}

/**
 * Listen for the one host message (session token). Returns an unlisten
 * function for effect cleanup.
 */
export function listenForSession(
  onToken: (
    token: string,
    locale?: "es" | "en",
    theme?: "dark" | "light",
    executionMode?: ExecutionMode,
  ) => void,
  scope: ListenScope | null = null,
  expectedParent: PostTarget | null = null,
): () => void {
  const holder =
    scope ?? (typeof window !== "undefined" ? window : null);
  const parent = expectedParent ?? (typeof window !== "undefined" ? window.parent : null);
  if (!holder || !parent) return () => {};
  const listener = (event: { origin: string; data: unknown; source: unknown }) => {
    if (event.source !== parent || !isTrustedHostOrigin(event.origin)) return;
    if (!isSessionMessage(event.data)) return;
    if (event.data.execution_mode) {
      onToken(event.data.token, event.data.locale, event.data.theme, event.data.execution_mode);
    } else if (event.data.theme) {
      onToken(event.data.token, event.data.locale, event.data.theme);
    } else if (event.data.locale) {
      onToken(event.data.token, event.data.locale);
    } else {
      onToken(event.data.token);
    }
  };
  holder.addEventListener("message", listener);
  return () => holder.removeEventListener("message", listener);
}
