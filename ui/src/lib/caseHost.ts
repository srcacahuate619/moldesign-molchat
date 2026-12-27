import { isTrustedHostOrigin } from "./hostSession";

export type CaseStatus = "created" | "exists" | "failed" | "unknown";
export interface CaseResult { status: CaseStatus; reason?: string }

/** Request one host operation. Timeouts cancel the host confirmation card and never imply write failure. */
export function createCaseInHost(requestId: string, name: string): Promise<CaseResult> {
  if (window.parent === window) return Promise.resolve({ status: "failed" });
  return new Promise((resolve) => {
    const finish = (result: CaseResult) => {
      window.clearTimeout(timer);
      window.removeEventListener("message", onMessage);
      resolve(result);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || !isTrustedHostOrigin(event.origin)) return;
      const data = event.data;
      if (!data || data.type !== "molchat-case-result" || data.request_id !== requestId) return;
      if (data.status === "created" || data.status === "exists" || data.status === "failed" || data.status === "unknown") {
        const res: CaseResult = { status: data.status };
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
    window.parent.postMessage({ type: "molchat-host-message", kind: "create_case", request_id: requestId, name }, "*");
  });
}
