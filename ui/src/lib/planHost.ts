import { isTrustedHostOrigin } from "./hostSession";

export interface HostCaseItem {
  id: string;
  name: string;
}

export interface PickedReceptorResult {
  status: "picked" | "cancelled" | "unavailable";
  pdb_id?: string;
  name?: string;
}

function randomRequestId(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function isHostedInMolDesign(): boolean {
  return typeof window !== "undefined" && window.parent !== window;
}

/**
 * Read-only query to MolDesign host: list existing non-archived cases for the signed-in account.
 * Returns null when standalone or when the host does not answer.
 */
export function listCasesInHost(requestId = randomRequestId()): Promise<HostCaseItem[] | null> {
  if (!isHostedInMolDesign()) return Promise.resolve(null);
  return new Promise((resolve) => {
    const finish = (items: HostCaseItem[] | null) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(items);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-cases-result" || data.request_id !== requestId) return;
      if (!Array.isArray(data.cases)) return finish(null);
      const valid: HostCaseItem[] = [];
      for (const row of data.cases) {
        if (
          row &&
          typeof row === "object" &&
          typeof row.id === "string" &&
          row.id.length > 0 &&
          typeof row.name === "string" &&
          row.name.trim().length > 0
        ) {
          valid.push({ id: row.id.slice(0, 120), name: row.name.trim().slice(0, 100) });
        }
      }
      finish(valid);
    };
    const timer = window.setTimeout(() => finish(null), 5000);
    window.addEventListener("message", onMessage);
    window.parent.postMessage(
      { type: "molchat-host-message", kind: "list_cases", request_id: requestId },
      "*",
    );
  });
}

/**
 * Ask the MolDesign host to open the real Receptor Catalog modal (`TargetSelectorModal`)
 * and return the selected receptor PDB ID (and display name) deterministically.
 */
export function pickReceptorInHost(
  currentPdbId?: string,
  requestId = randomRequestId(),
): Promise<PickedReceptorResult> {
  if (!isHostedInMolDesign()) return Promise.resolve({ status: "unavailable" });
  const current = currentPdbId?.trim() || "-";
  return new Promise((resolve) => {
    const finish = (result: PickedReceptorResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-receptor-picked" || data.request_id !== requestId) return;
      if (data.status === "cancelled") return finish({ status: "cancelled" });
      if (
        data.status === "picked" &&
        typeof data.pdb_id === "string" &&
        /^[A-Za-z0-9_-]{1,64}$/.test(data.pdb_id)
      ) {
        const name = typeof data.name === "string" ? data.name.trim().slice(0, 160) : undefined;
        return finish({ status: "picked", pdb_id: data.pdb_id, ...(name ? { name } : {}) });
      }
      finish({ status: "unavailable" });
    };
    const timer = window.setTimeout(() => finish({ status: "cancelled" }), 300_000);
    window.addEventListener("message", onMessage);
    window.parent.postMessage(
      {
        type: "molchat-host-message",
        kind: "pick_receptor",
        request_id: requestId,
        current_pdb_id: current,
      },
      "*",
    );
  });
}
