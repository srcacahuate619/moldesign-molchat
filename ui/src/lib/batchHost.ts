import { isTrustedHostOrigin } from "./hostSession";

export type BatchHostStatus = "started" | "blocked" | "busy" | "failed" | "cancelled" | "unknown" | "unsupported";

export type BatchHostResult =
  | { status: "started"; run_id: string; cohort_id?: string }
  | { status: Exclude<BatchHostStatus, "started">; reason?: string };

const STATUSES: BatchHostStatus[] = ["started", "blocked", "busy", "failed", "cancelled", "unknown", "unsupported"];

export interface BatchHostMolecule {
  name: string;
  smiles: string;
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
 * Ask the MolDesign host's Batch (Cohortes) tab to define, preflight, freeze and launch the cohort in view
 * with PilotoAutomático + MolChat cursor animation. Once launched, the user gets free control and can switch tabs.
 */
export function runBatchCohortInHost(
  targetPdbId: string,
  molecules: BatchHostMolecule[],
  name?: string,
): Promise<BatchHostResult> {
  if (typeof window === "undefined" || window.parent === window) {
    return Promise.resolve({ status: "unsupported" });
  }
  const requestId = randomRequestId();
  return new Promise((resolve) => {
    const finish = (result: BatchHostResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-batch-result" || data.request_id !== requestId) return;
      if (!STATUSES.includes(data.status)) return;
      if (data.status === "started") {
        if (typeof data.run_id !== "string" || !/^[A-Za-z0-9_-]{6,80}$/.test(data.run_id)) return;
        const cohortId =
          typeof data.cohort_id === "string" && /^[A-Za-z0-9_-]{6,80}$/.test(data.cohort_id)
            ? data.cohort_id
            : undefined;
        finish({ status: "started", run_id: data.run_id, ...(cohortId ? { cohort_id: cohortId } : {}) });
        return;
      }
      const reason =
        typeof data.reason === "string" && data.reason.length <= 300 && !/[\x00-\x1f]/.test(data.reason)
          ? data.reason
          : undefined;
      finish({ status: data.status, ...(reason ? { reason } : {}) });
    };
    const timer = window.setTimeout(() => finish({ status: "unknown" }), 95000);
    window.addEventListener("message", onMessage);
    const cohortName = (name && name.trim() ? name.trim() : `MolChat · ${targetPdbId}`).slice(0, 100);
    const payload = JSON.stringify({
      target_pdb_id: targetPdbId,
      name: cohortName,
      molecules,
    });
    window.parent.postMessage(
      {
        type: "molchat-host-message",
        kind: "run_batch_cohort",
        request_id: requestId,
        payload,
      },
      "*",
    );
  });
}

/** Ask the host to switch to the Batch (Cohortes) tab for an active or finished run. */
export function openBatchInHost(batchId: string): boolean {
  if (typeof window === "undefined" || window.parent === window || !batchId) {
    return false;
  }
  window.parent.postMessage(
    {
      type: "molchat-host-message",
      kind: "open_batch",
      batch_id: batchId,
    },
    "*",
  );
  return true;
}
