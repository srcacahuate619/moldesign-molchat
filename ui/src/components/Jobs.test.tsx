import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Jobs from "./Jobs";
import { strings } from "../lib/i18n";

afterEach(cleanup);

const { mockGet, mockCancel, mockStream, mockListJobs, mockListConvs, mockDeleteConv } = vi.hoisted(() => ({
  mockGet: vi.fn(),
  mockCancel: vi.fn(),
  mockStream: vi.fn(),
  mockListJobs: vi.fn().mockResolvedValue([]),
  mockListConvs: vi.fn().mockResolvedValue([]),
  mockDeleteConv: vi.fn().mockResolvedValue({ deleted: true }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      getExecution: mockGet,
      cancelExecution: mockCancel,
      listHarnessJobs: mockListJobs,
      listConversations: mockListConvs,
      deleteConversation: mockDeleteConv,
    },
    openEventStream: mockStream,
  };
});

const DONE = {
  id: "e-1",
  digest: "sha256:test-digest",
  state: "completed",
  report: {
    outcomes: [
      {
        id: "s1",
        capability: "list_targets",
        state: "completed",
        result_sha256: "sha256:test-outcome",
      },
    ],
  },
};

function renderJobs(focusId: string | null = "e-1") {
  return render(
    <Jobs
      token="test-token"
      t={(key) => strings("es")[key]}
      focusId={focusId}
      onSessionInvalid={() => {}}
    />,
  );
}

describe("Jobs", () => {
  it("shows the empty state without executions", async () => {
    renderJobs(null);
    expect(await screen.findByText(/Sin trabajos/)).toBeInTheDocument();
  });

  it("shows the tools and outcomes from a persisted conversation flow", async () => {
    mockListJobs.mockResolvedValueOnce([{ id: "job-1", conversation_id: "conv", state: "completed", created_at: 1,
      steps: [{ id: "a", tool: "pubchem_lookup", status: "ok" }, { id: "b", tool: "load_case_smiles", status: "applied" }] }]);
    renderJobs(null);
    expect(await screen.findByText("Flujo de MolChat")).toBeInTheDocument();
    expect(screen.getByText("pubchem_lookup")).toBeInTheDocument();
    expect(screen.getByText("load_case_smiles")).toBeInTheDocument();
    expect(screen.getByText("Completado")).toBeInTheDocument();
  });

  it("renders the terminal report with outcome hashes", async () => {
    mockGet.mockResolvedValue(DONE);
    renderJobs();
    await waitFor(() => expect(screen.getByText("Completado")).toBeInTheDocument());
    expect(screen.getByText("sha256:test-outcome")).toBeInTheDocument();
    expect(screen.queryByText(/Cancelar/)).not.toBeInTheDocument();
  });

  it("cancels running executions explicitly", async () => {
    mockGet.mockResolvedValue({ ...DONE, state: "running", report: null });
    mockCancel.mockResolvedValue({ cancelled: true, detail: "cancelling" });
    mockStream.mockReturnValue(() => {});
    renderJobs();
    await waitFor(() =>
      expect(screen.getByText("Cancelar trabajo")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByText("Cancelar trabajo"));
    await waitFor(() => expect(mockCancel).toHaveBeenCalledWith("test-token", "e-1"));
  });

  it("unifies conversations with their linked tool traces and groups repeated pubchem lookups", async () => {
    const onOpen = vi.fn();
    mockListConvs.mockResolvedValueOnce([
      { id: "conv-1", summary: "VMAT2 serie", updated_at: 1700000000, message_count: 6 },
    ]);
    mockListJobs.mockResolvedValueOnce([
      {
        id: "job-vmat2",
        conversation_id: "conv-1",
        state: "completed",
        created_at: 1700000000,
        steps: [
          { id: "s1", tool: "create_case", status: "created", detail: "name: VMAT2" },
          { id: "s2", tool: "pubchem_lookup", status: "ok", detail: "name: aspirin" },
          { id: "s3", tool: "pubchem_lookup", status: "ok", detail: "name: ketanserin" },
          { id: "s4", tool: "pubchem_lookup", status: "ok", detail: "name: valbenazine" },
        ],
      },
    ]);
    render(
      <Jobs
        token="test-token"
        t={(key) => strings("es")[key]}
        focusId={null}
        onOpenConversation={onOpen}
        onSessionInvalid={() => {}}
      />,
    );
    expect(await screen.findByText("VMAT2 serie")).toBeInTheDocument();
    expect(screen.getByText("× 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(onOpen).toHaveBeenCalledWith("conv-1");
  });

  it("requires explicit confirmation before deleting a conversation", async () => {
    mockListConvs.mockResolvedValueOnce([
      { id: "conv-del", summary: "Conversación a confirmar", updated_at: 1700000000, message_count: 2 },
    ]);
    renderJobs(null);
    expect(await screen.findByText("Conversación a confirmar")).toBeInTheDocument();
    // First click reveals inline confirmation without calling DELETE.
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Conversación a confirmar" }));
    expect(mockDeleteConv).not.toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "¿Eliminar?" })).toBeInTheDocument();
    // Cancelling aborts deletion cleanly.
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(mockDeleteConv).not.toHaveBeenCalled();
    expect(screen.queryByRole("group", { name: "¿Eliminar?" })).not.toBeInTheDocument();
    // Confirming calls DELETE exactly once.
    fireEvent.click(screen.getByRole("button", { name: "Eliminar Conversación a confirmar" }));
    fireEvent.click(screen.getByRole("button", { name: "Eliminar" }));
    await waitFor(() => expect(mockDeleteConv).toHaveBeenCalledWith("test-token", "conv-del"));
  });
});
