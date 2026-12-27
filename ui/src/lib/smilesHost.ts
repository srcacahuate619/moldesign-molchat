import { isTrustedHostOrigin } from "./hostSession";

export type SmilesStatus = "applied" | "not_found" | "ambiguous" | "busy" | "failed" | "unknown";
export interface SmilesResult { status: SmilesStatus; reason?: string }

export function loadSmilesInHost(requestId: string, caseName: string, smiles: string): Promise<SmilesResult> {
  if (window.parent === window) return Promise.resolve({ status: "failed" });
  return new Promise((resolve) => {
    const finish = (result: SmilesResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-smiles-result" || data.request_id !== requestId) return;
      if (["applied", "not_found", "ambiguous", "busy", "failed", "unknown"].includes(data.status)) {
        const res: SmilesResult = { status: data.status as SmilesStatus };
        if (typeof data.reason === "string" && data.reason.length <= 200 && !/[\x00-\x1f]/.test(data.reason)) {
          res.reason = data.reason;
        }
        finish(res);
      }
    };
    const timer = window.setTimeout(() => {
      window.parent.postMessage({ type: "molchat-host-message", kind: "cancel_pending_action", request_id: requestId }, "*");
      finish({ status: "unknown" });
    }, 50000);
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "molchat-host-message", kind: "load_case_smiles", request_id: requestId, case_name: caseName, smiles }, "*");
  });
}
