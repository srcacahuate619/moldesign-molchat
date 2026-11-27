import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Plans from "./Plans";
import { strings } from "../lib/i18n";

afterEach(cleanup);

const {
  mockPropose,
  mockSubmit,
  mockListSaved,
  mockCreateSaved,
  mockIsHosted,
  mockListCases,
  mockPickReceptor,
} = vi.hoisted(() => ({
  mockPropose: vi.fn(),
  mockSubmit: vi.fn(),
  mockListSaved: vi.fn().mockResolvedValue([]),
  mockCreateSaved: vi.fn(),
  mockIsHosted: vi.fn().mockReturnValue(false),
  mockListCases: vi.fn().mockResolvedValue(null),
  mockPickReceptor: vi.fn().mockResolvedValue({ status: "unavailable" }),
}));

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      proposePlan: mockPropose,
      submitExecution: mockSubmit,
      listSavedPlans: mockListSaved,
      createSavedPlan: mockCreateSaved,
    },
  };
});

vi.mock("../lib/planHost", () => ({
  isHostedInMolDesign: () => mockIsHosted(),
  listCasesInHost: () => mockListCases(),
  pickReceptorInHost: (pdb?: string) => mockPickReceptor(pdb),
}));

const CATALOG = [
  { name: "list_targets", description: "", risk: "read", epistemic_class: "dato persistido" },
  { name: "cancel_evaluation", description: "", risk: "write", epistemic_class: "dato persistido" },
];

const PLAN = {
  goal: "Cancelar",
  steps: [
    { id: "s1", capability: "cancel_evaluation", arguments: { task_id: "t-1" }, rationale: "" },
  ],
  planner: "fake",
  schema: "/1",
};

function renderPlans() {
  return render(
    <Plans
      token="test-token"
      catalog={CATALOG}
      t={(key) => strings("es")[key]}
      onSessionInvalid={() => {}}
      onExecuted={() => {}}
    />,
  );
}

describe("Plans", () => {
  it("shows empty state with no built-in templates when no plans are saved", async () => {
    mockIsHosted.mockReturnValue(false);
    mockListSaved.mockResolvedValue([]);
    renderPlans();
    expect(await screen.findByText("Aún no tienes planes guardados")).toBeInTheDocument();
    expect(screen.queryByText(/Barrido de serie/)).not.toBeInTheDocument();
  });

  it("shows the digest, risks and per-step approval for sensitive plans", async () => {
    mockIsHosted.mockReturnValue(false);
    mockPropose.mockResolvedValue({ plan: PLAN, digest: "sha256:test-digest" });
    renderPlans();
    fireEvent.change(screen.getByPlaceholderText(/Objetivo/), {
      target: { value: "cancela t-1" },
    });
    fireEvent.click(screen.getByText("Proponer plan"));
    await waitFor(() =>
      expect(screen.getByText("sha256:test-digest")).toBeInTheDocument(),
    );
    expect(screen.getByText(/write/)).toBeInTheDocument();
    expect(screen.getByText(/exige tu aprobación/)).toBeInTheDocument();
    const check = screen.getByRole("checkbox");
    expect(check).not.toBeChecked();
    fireEvent.click(check);
    expect(check).toBeChecked();
  });

  it("submits the shown digest with the checked steps only", async () => {
    mockIsHosted.mockReturnValue(false);
    mockPropose.mockResolvedValue({ plan: PLAN, digest: "sha256:test-digest" });
    mockSubmit.mockResolvedValue({ id: "e-1", digest: "sha256:test-digest", state: "queued" });
    const onExecuted = vi.fn();
    render(
      <Plans
        token="test-token"
        catalog={CATALOG}
        t={(key) => strings("es")[key]}
        onSessionInvalid={() => {}}
        onExecuted={onExecuted}
      />,
    );
    fireEvent.change(screen.getByPlaceholderText(/Objetivo/), {
      target: { value: "cancela t-1" },
    });
    fireEvent.click(screen.getByText("Proponer plan"));
    await waitFor(() =>
      expect(screen.getByText("sha256:test-digest")).toBeInTheDocument(),
    );
    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Ejecutar con esta aprobación"));
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    expect(mockSubmit).toHaveBeenCalledWith("test-token", PLAN, {
      approval_digest: "sha256:test-digest",
      approved_steps: ["s1"],
    });
    expect(onExecuted).toHaveBeenCalledWith("e-1");
  });

  it("lists existing MolDesign cases deterministically and opens the receptor catalog modal", async () => {
    mockIsHosted.mockReturnValue(true);
    mockListSaved.mockResolvedValue([]);
    mockListCases.mockResolvedValue([
      { id: "c-1", name: "VMAT2 real" },
      { id: "c-2", name: "NET serie" },
    ]);
    mockPickReceptor.mockResolvedValue({
      status: "picked",
      pdb_id: "8T69",
      name: "VMAT2",
    });
    mockCreateSaved.mockResolvedValue({
      id: "saved-1",
      name: "Mi barrido VMAT2",
      description: "",
      kind: "iteration",
      params: { case_mode: "existing", case_name: "NET serie", pdb_id: "8T69", receptor_name: "VMAT2", ligands: ["ketanserin"], threshold_kcal: -8.5 },
      created_at: 1,
      updated_at: 1,
    });
    const onRunInChat = vi.fn();

    render(
      <Plans
        token="test-token"
        catalog={CATALOG}
        locale="es"
        t={(key) => strings("es")[key]}
        onSessionInvalid={() => {}}
        onRunInChat={onRunInChat}
        onExecuted={() => {}}
      />,
    );

    await waitFor(() => expect(mockListCases).toHaveBeenCalled());
    fireEvent.click(screen.getAllByRole("button", { name: /Nuevo plan/i })[0]);

    // Deterministic select lists existing cases + create new option; no free text input until "new" is picked
    const caseSelect = screen.getByLabelText("Caso") as HTMLSelectElement;
    expect(caseSelect.tagName).toBe("SELECT");
    expect(screen.queryByPlaceholderText("Nombre del caso nuevo…")).not.toBeInTheDocument();
    fireEvent.change(caseSelect, { target: { value: "NET serie" } });

    // Open MolDesign receptor catalog modal
    fireEvent.click(screen.getByRole("button", { name: "Catálogo de receptores" }));
    await waitFor(() => expect(screen.getByText("8T69")).toBeInTheDocument());

    // Add a ligand and name the plan
    fireEvent.change(screen.getByLabelText("Nombre del plan"), {
      target: { value: "Mi barrido VMAT2" },
    });
    fireEvent.change(screen.getByPlaceholderText(/Añadir ligando/), {
      target: { value: "ketanserin" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Añadir" }));

    // Launch into Chat -> explicitly reuses existing case deterministically
    fireEvent.click(screen.getByRole("button", { name: /Lanzar en Chat/i }));
    expect(onRunInChat).toHaveBeenCalledTimes(1);
    expect(onRunInChat.mock.calls[0][0]).toContain("caso existente «NET serie»");
    expect(onRunInChat.mock.calls[0][0]).toContain("8T69");

    // Switching to "+ Crear un caso nuevo…" reveals the free-text input
    fireEvent.change(caseSelect, { target: { value: "__new__" } });
    expect(screen.getByPlaceholderText("Nombre del caso nuevo…")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Guardar plan" }));
    await waitFor(() => expect(mockCreateSaved).toHaveBeenCalledTimes(1));
  });
});
