import { isTrustedHostOrigin } from "./hostSession";

export type ReceptorStatus = "applied" | "already_selected" | "case_not_found" | "case_ambiguous" | "receptor_not_found" | "receptor_ambiguous" | "unavailable" | "locked" | "busy" | "save_failed" | "failed" | "unknown";
export interface ReceptorResult { status: ReceptorStatus; reason?: string }

export function assignReceptorInHost(requestId: string, caseName: string, pdbId: string): Promise<ReceptorResult> {
  if (window.parent === window) return Promise.resolve({ status: "failed" });
  return new Promise((resolve) => {
    const finish = (result: ReceptorResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-receptor-result" || data.request_id !== requestId) return;
      if (["applied", "already_selected", "case_not_found", "case_ambiguous", "receptor_not_found", "receptor_ambiguous", "unavailable", "locked", "busy", "save_failed", "failed", "unknown"].includes(data.status)) {
        const res: ReceptorResult = { status: data.status as ReceptorStatus };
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
    window.parent.postMessage({ type: "molchat-host-message", kind: "assign_case_receptor", request_id: requestId, case_name: caseName, pdb_id: pdbId }, "*");
  });
}
