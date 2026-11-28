import "@testing-library/jest-dom/vitest";
import { StrictMode } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";

const {
  mockCatalog,
  mockVersion,
  mockProviderSummary,
  mockListConvs,
  mockGetConv,
  mockDeleteConv,
  mockListJobs,
  mockListSavedPlans,
  mockTurnNotebookFile,
  mockOpenChatStream,
  mockNotifyHost,
} = vi.hoisted(() => ({
  mockCatalog: vi.fn(),
  mockVersion: vi.fn(),
  mockProviderSummary: vi.fn(),
  mockListConvs: vi.fn(),
  mockGetConv: vi.fn(),
  mockDeleteConv: vi.fn(),
  mockListJobs: vi.fn(),
  mockListSavedPlans: vi.fn(),
  mockTurnNotebookFile: vi.fn(),
  mockOpenChatStream: vi.fn(),
  mockNotifyHost: vi.fn(),
}));

vi.mock("./lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("./lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      catalog: mockCatalog,
      version: mockVersion,
      providerSummary: mockProviderSummary,
      listConversations: mockListConvs,
      getConversation: mockGetConv,
      deleteConversation: mockDeleteConv,
      listHarnessJobs: mockListJobs,
      listSavedPlans: mockListSavedPlans,
      turnNotebookFile: mockTurnNotebookFile,
    },
    openChatStream: mockOpenChatStream,
  };
});

vi.mock("./lib/hostNotify", () => ({
  newNoticeId: () => "a".repeat(32),
  notifyHost: mockNotifyHost,
}));

vi.mock("./lib/hostSession", () => ({
  announceReady: vi.fn(),
  listenForSession: () => () => {},
}));

vi.mock("./lib/planHost", () => ({
  isHostedInMolDesign: () => false,
  listCasesInHost: vi.fn().mockResolvedValue([]),
  pickReceptorInHost: vi.fn().mockResolvedValue({ status: "cancelled" }),
}));

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  sessionStorage.setItem("molchat.session", "mh1.test-token");
  mockCatalog.mockResolvedValue([]);
  mockVersion.mockResolvedValue({ stt: "none" });
  mockProviderSummary.mockResolvedValue({
    hosted: true,
    active: { id: "opencode-go", name: "OpenCode Go", model: "deepseek-v4.1-flash", remote: true },
  });
  mockListConvs.mockResolvedValue([]);
  mockGetConv.mockResolvedValue({ messages: [] });
  mockDeleteConv.mockResolvedValue({ deleted: true });
  mockListJobs.mockResolvedValue([]);
  mockListSavedPlans.mockResolvedValue([]);
  mockTurnNotebookFile.mockResolvedValue(new Blob(["%PDF-1.4\n"], { type: "application/pdf" }));
  mockOpenChatStream.mockReset();
  mockNotifyHost.mockReset();
  URL.createObjectURL = vi.fn(() => "blob:mock-notebook");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function renderStrictApp() {
  return render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

describe("App tab cache, History Abrir, and notifications", () => {
  it("preserves live messages, draft text, collapsible steps, and notebook button across tab switches", async () => {
    const abortSpy = vi.fn();
    mockOpenChatStream.mockImplementation((_t: string, _b: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => {
        onEvent({ type: "conversation", id: "conv-live" });
        onEvent({
          type: "result",
          result: {
            text: "Ketanserina obtuvo -11.2 kcal/mol en 8T69.",
            intent: "harness",
            used_llm: true,
            latency_ms: 1420,
            verified_values: [-11.2],
            evidence: [],
            steps: [{ id: "s1", tool: "list_evaluations", status: "ok", detail: "8T69", duration_ms: 210 }],
            notebook: { id: "nb-live", files: ["cuaderno.pdf", "cuaderno.md"] },
          },
        });
      });
      return abortSpy;
    });

    renderStrictApp();

    const input = screen.getByPlaceholderText(/Escribe una pregunta científica/i);
    fireEvent.change(input, { target: { value: "Audita Ketanserina en 8T69" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    expect(await screen.findByText(/Ketanserina obtuvo -11\.2 kcal\/mol/)).toBeInTheDocument();
    expect(screen.getByText("1 paso · 1.4 s")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar cuaderno (PDF)" })).toBeInTheDocument();

    // Type a draft before leaving Chat tab
    fireEvent.change(input, { target: { value: "borrador sin enviar" } });

    // Switch through Historial -> Planes -> Ajustes -> Chat
    fireEvent.click(screen.getByRole("button", { name: "Historial" }));
    fireEvent.click(screen.getByRole("button", { name: "Planes" }));
    fireEvent.click(screen.getByRole("button", { name: "Ajustes" }));
    fireEvent.click(screen.getByRole("button", { name: "Chat" }));

    expect(abortSpy).not.toHaveBeenCalled();
    expect(screen.getByText(/Ketanserina obtuvo -11\.2 kcal\/mol/)).toBeInTheDocument();
    expect(screen.getByDisplayValue("borrador sin enviar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Descargar cuaderno (PDF)" })).toBeInTheDocument();
    expect(mockGetConv).not.toHaveBeenCalled();
  });

  it("keeps an in-flight SSE stream alive while visiting Historial and returning to Chat", async () => {
    const abortSpy = vi.fn();
    let emit!: (e: Record<string, unknown>) => void;
    mockOpenChatStream.mockImplementation((_t: string, _b: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      emit = onEvent;
      return abortSpy;
    });

    renderStrictApp();

    const input = screen.getByPlaceholderText(/Escribe una pregunta científica/i);
    fireEvent.change(input, { target: { value: "Consulta larga" } });
    fireEvent.click(screen.getByRole("button", { name: "Enviar" }));

    act(() => {
      emit({ type: "conversation", id: "conv-inflight" });
      emit({ type: "activity", phase: "tool_start", id: "t1", tool: "compare_poses" });
    });
    expect(await screen.findByText("Comparar poses")).toBeInTheDocument();

    // Switch to Historial mid-stream and return
    fireEvent.click(screen.getByRole("button", { name: "Historial" }));
    fireEvent.click(screen.getByRole("button", { name: "Chat" }));

    expect(abortSpy).not.toHaveBeenCalled();
    expect(screen.getByText("Comparar poses")).toBeInTheDocument();

    act(() => {
      emit({ type: "activity", phase: "tool_end", id: "t1", status: "ok", duration_ms: 850 });
      emit({
        type: "result",
        result: {
          text: "Comparación terminada mientras navegabas.",
          intent: "harness",
          used_llm: true,
          latency_ms: 910,
          verified_values: [],
          evidence: [],
          steps: [{ id: "t1", tool: "compare_poses", status: "ok", duration_ms: 850 }],
        },
      });
    });

    expect(await screen.findByText("Comparación terminada mientras navegabas.")).toBeInTheDocument();
  });

  it("opens a saved conversation when clicking Abrir in Historial, hides 0-message stubs, and notifies on PDF download", async () => {
    mockListConvs.mockResolvedValue([
      { id: "conv-empty", summary: "", updated_at: 1700000100, message_count: 0 },
      { id: "conv-real", summary: "Informe pre-decisión 8T69", updated_at: 1700000050, message_count: 2 },
    ]);
    mockListJobs.mockResolvedValue([
      {
        id: "job-real",
        conversation_id: "conv-real",
        state: "completed",
        created_at: 1700000050,
        updated_at: 1700000055,
        steps: [{ id: "s1", tool: "compare_poses", status: "ok", detail: "poses 1 y 2" }],
      },
    ]);
    mockGetConv.mockResolvedValue({
      id: "conv-real",
      summary: "Informe pre-decisión 8T69",
      messages: [
        { role: "user", content: "Compara pose 1 y pose 2 de Ketanserina" },
        {
          role: "assistant",
          content: "Diferencia de +0.927 kcal/mol (casi empate).",
          steps: [{ id: "s1", tool: "compare_poses", status: "ok", detail: "poses 1 y 2", duration_ms: 3000 }],
          latency_ms: 4200,
          notebook: { id: "conv:conv-real:1", files: ["cuaderno.md", "cuaderno.pdf"] },
        },
      ],
    });

    renderStrictApp();

    // Go to Historial and click Abrir on conv-real
    fireEvent.click(screen.getByRole("button", { name: "Historial" }));
    expect(await screen.findByText("Informe pre-decisión 8T69")).toBeInTheDocument();
    // 0-message aborted conversation does not show a broken Abrir button
    const openButtons = screen.getAllByRole("button", { name: "Abrir" });
    expect(openButtons).toHaveLength(1);

    fireEvent.click(openButtons[0]);

    await waitFor(() => expect(mockGetConv).toHaveBeenCalledWith("mh1.test-token", "conv-real"));
    expect(await screen.findByText("Diferencia de +0.927 kcal/mol (casi empate).")).toBeInTheDocument();
    expect(screen.getByText("1 paso · 4.2 s")).toBeInTheDocument();

    // Download persisted PDF notebook
    fireEvent.click(screen.getByRole("button", { name: "Descargar cuaderno (PDF)" }));
    await waitFor(() =>
      expect(mockTurnNotebookFile).toHaveBeenCalledWith("mh1.test-token", "conv:conv-real:1", "cuaderno.pdf"),
    );
    expect(mockNotifyHost).toHaveBeenCalledWith("a".repeat(32), "started", expect.stringContaining(".pdf"));
    expect(mockNotifyHost).toHaveBeenCalledWith("a".repeat(32), "done", expect.stringContaining(".pdf"));

    // Click "+ Nueva conversación", switch tabs, and verify conv-real does NOT get re-opened
    mockGetConv.mockClear();
    fireEvent.click(screen.getByRole("button", { name: /Nueva conversación/i }));
    expect(screen.queryByText("Diferencia de +0.927 kcal/mol (casi empate).")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Historial" }));
    fireEvent.click(screen.getByRole("button", { name: "Chat" }));
    expect(mockGetConv).not.toHaveBeenCalled();
    expect(screen.queryByText("Diferencia de +0.927 kcal/mol (casi empate).")).not.toBeInTheDocument();
  });
});
