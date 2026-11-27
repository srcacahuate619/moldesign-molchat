import { describe, expect, it, vi } from "vitest";
import { listCasesInHost, pickReceptorInHost } from "./planHost";

describe("planHost", () => {
  it("returns null / unavailable when unhosted (standalone)", async () => {
    expect(await listCasesInHost("a".repeat(32))).toBeNull();
    expect(await pickReceptorInHost("8T69", "b".repeat(32))).toEqual({ status: "unavailable" });
  });

  it("requests existing cases from trusted parent host and validates response", async () => {
    const postMessage = vi.fn();
    const fakeParent = { postMessage };
    const originalParent = window.parent;
    Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });
    try {
      const reqId = "c".repeat(32);
      const promise = listCasesInHost(reqId);
      expect(postMessage).toHaveBeenCalledWith(
        { type: "molchat-host-message", kind: "list_cases", request_id: reqId },
        "*",
      );
      // Untrusted origin is ignored
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "https://evil.example.com",
          source: fakeParent as unknown as MessageEventSource,
          data: { type: "molchat-cases-result", request_id: reqId, cases: [{ id: "x", name: "Mal" }] },
        }),
      );
      // Trusted loopback origin resolves
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://127.0.0.1:3000",
          source: fakeParent as unknown as MessageEventSource,
          data: {
            type: "molchat-cases-result",
            request_id: reqId,
            cases: [
              { id: "c-1", name: "VMAT2 serie" },
              { id: "", name: "ignored" },
            ],
          },
        }),
      );
      expect(await promise).toEqual([{ id: "c-1", name: "VMAT2 serie" }]);
    } finally {
      Object.defineProperty(window, "parent", { value: originalParent, configurable: true });
    }
  });

  it("opens receptor picker in host and receives deterministic selection", async () => {
    const postMessage = vi.fn();
    const fakeParent = { postMessage };
    const originalParent = window.parent;
    Object.defineProperty(window, "parent", { value: fakeParent, configurable: true });
    try {
      const reqId = "d".repeat(32);
      const promise = pickReceptorInHost("8T69", reqId);
      expect(postMessage).toHaveBeenCalledWith(
        {
          type: "molchat-host-message",
          kind: "pick_receptor",
          request_id: reqId,
          current_pdb_id: "8T69",
        },
        "*",
      );
      window.dispatchEvent(
        new MessageEvent("message", {
          origin: "http://tauri.localhost",
          source: fakeParent as unknown as MessageEventSource,
          data: {
            type: "molchat-receptor-picked",
            request_id: reqId,
            status: "picked",
            pdb_id: "7E2Y",
            name: "Dopamine D2 receptor",
          },
        }),
      );
      expect(await promise).toEqual({
        status: "picked",
        pdb_id: "7E2Y",
        name: "Dopamine D2 receptor",
      });
    } finally {
      Object.defineProperty(window, "parent", { value: originalParent, configurable: true });
    }
  });
});
