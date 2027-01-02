import "@testing-library/jest-dom/vitest";
import type { ReactElement } from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import Chat from "./Chat";
import { ApiError } from "../lib/api";
import { strings } from "../lib/i18n";

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear(); });

const { mockList, mockGet, mockStream, mockCreateCase, mockReportCase, mockLoadSmiles, mockReportSmiles, mockAssignReceptor, mockReportReceptor, mockEvaluate, mockReportEvaluation, mockReadEditor, mockReportEditor, mockStartVoice, mockStartLiveVoice, mockTranscribeVoice, mockStreamVoiceStart, mockStreamVoicePush, mockStreamVoiceFinish, mockSelectPubchem } = vi.hoisted(() => ({
  mockList: vi.fn(),
  mockGet: vi.fn(),
  mockStream: vi.fn(),
  mockCreateCase: vi.fn(),
  mockReportCase: vi.fn(),
  mockLoadSmiles: vi.fn(),
  mockReportSmiles: vi.fn(),
  mockAssignReceptor: vi.fn(),
  mockReportReceptor: vi.fn(),
  mockEvaluate: vi.fn(),
  mockReportEvaluation: vi.fn(),
  mockReadEditor: vi.fn(),
  mockReportEditor: vi.fn(),
  mockStartVoice: vi.fn(),
  mockStartLiveVoice: vi.fn(),
  mockTranscribeVoice: vi.fn(),
  mockStreamVoiceStart: vi.fn(),
  mockStreamVoicePush: vi.fn(),
  mockStreamVoiceFinish: vi.fn(),
  mockSelectPubchem: vi.fn(),
}));

vi.mock("../lib/caseHost", () => ({ createCaseInHost: mockCreateCase }));
vi.mock("../lib/smilesHost", () => ({ loadSmilesInHost: mockLoadSmiles }));
vi.mock("../lib/receptorHost", () => ({ assignReceptorInHost: mockAssignReceptor }));
vi.mock("../lib/evaluationHost", () => ({ evaluateCaseInHost: mockEvaluate }));
vi.mock("../lib/editorHost", () => ({ readEditorInHost: mockReadEditor }));
vi.mock("../lib/voice", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/voice")>();
  return {
    ...original,
    isVoiceSupported: () => true,
    startRecording: mockStartVoice,
    startLiveRecording: mockStartLiveVoice,
    toWavMono16: vi.fn().mockResolvedValue(new Blob(["wav"])),
  };
});

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      listConversations: mockList,
      getConversation: mockGet,
      reportCaseResult: mockReportCase,
      reportSmilesResult: mockReportSmiles,
      reportReceptorResult: mockReportReceptor,
      reportEvaluationResult: mockReportEvaluation,
      reportEditorResult: mockReportEditor,
      transcribe: mockTranscribeVoice,
      startTranscribeStream: mockStreamVoiceStart,
      pushTranscribeChunk: mockStreamVoicePush,
      finishTranscribeStream: mockStreamVoiceFinish,
      cancelTranscribeStream: vi.fn().mockResolvedValue({ cancelled: true }),
      selectPubchem: mockSelectPubchem,
    },
    openChatStream: mockStream,
  };
});

function renderChat(extra?: { openConversation?: { id: string; seq: number } | null; queuedPrompt?: { text: string; seq: number } | null; voiceAvailable?: boolean }) {
  return render(
    <Chat
      token="test-token"
      lang="es"
      t={(key) => strings("es")[key]}
      openConversation={extra?.openConversation}
      queuedPrompt={extra?.queuedPrompt}
      voiceAvailable={extra?.voiceAvailable}
      onSessionInvalid={() => {}}
    />,
  );
}

describe("Chat error turn with idempotent retry", () => {
  beforeEach(() => { mockList.mockReset(); mockGet.mockReset(); mockStream.mockReset(); mockCreateCase.mockReset(); mockReportCase.mockReset(); mockStartVoice.mockReset(); mockStartLiveVoice.mockReset(); mockTranscribeVoice.mockReset(); mockStreamVoiceStart.mockReset(); mockStreamVoiceStart.mockRejectedValue(new Error("fallback")); mockStreamVoicePush.mockReset(); mockStreamVoiceFinish.mockReset(); mockSelectPubchem.mockReset(); });
  it("reopens the current conversation without creating another", async () => {
    mockList.mockResolvedValue([]);
    mockGet.mockResolvedValue({ messages: [{ role: "user", content: "hola" }, { role: "assistant", content: "respuesta guardada" }] });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => {
        onEvent({ type: "conversation", id: "saved-conversation" });
        onEvent({ type: "result", result: { text: "respuesta guardada", used_llm: true, latency_ms: 1, verified_values: [], evidence: [] } });
      });
      return () => {};
    });
    const rendered = renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "hola" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("respuesta guardada");
    rendered.unmount();
    renderChat();
    expect(await screen.findByText("respuesta guardada")).toBeInTheDocument();
    expect(mockGet).toHaveBeenCalledWith("test-token", "saved-conversation");
    expect(mockStream).toHaveBeenCalledTimes(1);
  });
  it("restores selectable references when reopening a conversation", async () => {
    mockGet.mockResolvedValue({ messages: [{ role: "user", content: "aspirina" }, { role: "assistant", content: "Elige" }],
      pending_references: [{ cid: 2244, name: "Aspirin", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2244" },
        { cid: 2245, name: "Otra", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2245" }] });
    renderChat({ openConversation: { id: "conv", seq: 1 } });
    expect(await screen.findByRole("link", { name: /Aspirin/ })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Seleccionar" })).toHaveLength(2);
  });
  it("shows the properties of a single result without a select button", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => {
        onEvent({ type: "conversation", id: "single" });
        onEvent({ type: "result", result: { text: "Encontré una referencia.", used_llm: true, latency_ms: 1, verified_values: [], evidence: [], references: [{
          cid: 3672, name: "Ibuprofen", source: "https://pubchem.ncbi.nlm.nih.gov/compound/3672",
          properties_available: true, properties: { MolecularFormula: "C13H18O2", MolecularWeight: "206.28", SMILES: "CC(C)CC1=CC=C(C=C1)C(C)C(=O)O", ConnectivitySMILES: "CC(C)CC1=CC=C(C=C1)C(C)C(=O)O" } }] } });
      });
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "busca ibuprofeno" } });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByText("C13H18O2")).toBeInTheDocument();
    expect(screen.getByText("206.28 g/mol")).toBeInTheDocument();
    expect(screen.getByText("CC(C)CC1=CC=C(C=C1)C(C)C(=O)O")).toBeInTheDocument();
    expect(screen.queryByText(/SMILES de conectividad/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Seleccionar" })).not.toBeInTheDocument();
  });
  it("restores single-result properties after reopening the conversation", async () => {
    mockGet.mockResolvedValue({ messages: [{ role: "user", content: "ibuprofeno" },
      { role: "assistant", content: "Resultado", references: [{ cid: 3672, name: "Ibuprofen",
        source: "https://pubchem.ncbi.nlm.nih.gov/compound/3672", properties_available: true,
        properties: { MolecularFormula: "C13H18O2" } }] }], pending_references: [] });
    renderChat({ openConversation: { id: "single-history", seq: 1 } });
    expect(await screen.findByText("C13H18O2")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Seleccionar" })).not.toBeInTheDocument();
  });
  it("keeps a long response progressive and offers only supported actions", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Resumen breve.\n\n" + "Detalle ".repeat(80), used_llm: true, latency_ms: 1, verified_values: [], evidence: [], references: [{ cid: 1, name: "Ejemplo", source: "https://pubchem.ncbi.nlm.nih.gov/compound/1", properties: { SMILES: "CCO" } }], suggested_actions: [{ kind: "verify_drawing", cid: 1, text: "Verificar dibujo" }] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "consulta" } });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByText("Resumen breve.")).toBeVisible();
    expect(screen.getByText("Explicación y respuesta completa").parentElement).toHaveAttribute("open");
    expect(screen.queryByRole("button", { name: "Comparar con MolDesign" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Verificar dibujo" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Abrir en Ketcher" })).not.toBeInTheDocument();
  });
  it("only displays the comparison table when the turn requested it", async () => {
    mockList.mockResolvedValue([]);
    const reference = { cid: 2244, name: "Aspirin", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2244", properties: { MolecularWeight: 180.16, SMILES: "CCO" } };
    const evidence = [{ tool: "compute_properties", label: "Aspirin", epistemic_class: "cálculo", source: "RDKit", values: { mw: "180.16" }, error: null,
      structure: { input_smiles: "CCO", canonical_smiles: "CCO", identity: "same", pubchem_cid: 2244 } }];
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Resultado", used_llm: true, latency_ms: 1, verified_values: [], evidence, references: [reference], comparison_cids: [], suggested_actions: [{ kind: "compare_with_moldesign", cid: 2244, text: "Compara la aspirina CID 2244 con MolDesign" }] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "propiedades" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("Resultado");
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Compara la aspirina CID 2244 con MolDesign" }));
    await waitFor(() => expect(mockStream).toHaveBeenCalledTimes(2));
    expect(mockStream.mock.calls[1][1]).toMatchObject({ text: expect.stringContaining("CID 2244") });
  });
  it("does not invent buttons when a reference has no model recommendations", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Referencia.", used_llm: true, latency_ms: 1, verified_values: [], evidence: [], references: [{ cid: 1, name: "Ejemplo", source: "https://pubchem.ncbi.nlm.nih.gov/compound/1", properties: { SMILES: "CCO" } }] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "consulta" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("Referencia.");
    expect(screen.queryByRole("button", { name: "Comparar con MolDesign" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Verificar dibujo" })).not.toBeInTheDocument();
  });

  it("shows at most three model-written actions and sends the visible text unchanged", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Consulta resuelta.", used_llm: true, latency_ms: 1, verified_values: [], evidence: [], suggested_actions: [
        { kind: "general", text: "Busca receptores para el caso prueba2" },
        { kind: "general", text: "Explica los métodos de cálculo" },
        { kind: "general", text: "Crea el caso siguiente" },
        { kind: "general", text: "Cuarta opción" },
      ] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "consulta" } });
    fireEvent.click(screen.getByText("Enviar"));
    const button = await screen.findByRole("button", { name: "Busca receptores para el caso prueba2" });
    expect(screen.getByRole("button", { name: "Explica los métodos de cálculo" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "Crea el caso siguiente" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Cuarta opción" })).not.toBeInTheDocument();
    fireEvent.click(button);
    await waitFor(() => expect(mockStream).toHaveBeenCalledTimes(2));
    expect(mockStream.mock.calls[1][1]).toMatchObject({ text: "Busca receptores para el caso prueba2" });
  });

  it("shows a confirmation card for a proposed action and runs nothing by itself", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Dejé preparado «Guardar en Moldex». Todavía no se hizo nada.", used_llm: true, latency_ms: 1, verified_values: [], evidence: [],
        action_proposals: [
          { id: "p-1", kind: "save_moldex", title: "Guardar en Moldex", lines: ["Corrida t-8t69 · receptor VMAT2"] },
          { id: "p-2", kind: "borrar_todo", title: "Acción desconocida", lines: [] },
        ] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "guarda la corrida" } });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByRole("group", { name: "Acción pendiente de tu confirmación" })).toBeInTheDocument();
    expect(screen.getByText("Corrida t-8t69 · receptor VMAT2")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Confirmar" })).toBeEnabled();
    expect(screen.queryByText("Acción desconocida")).not.toBeInTheDocument();
  });

  it("shows no card when the turn proposed nothing", async () => {
    mockList.mockResolvedValue([]);
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "Sin propuestas.", used_llm: true, latency_ms: 1, verified_values: [], evidence: [], action_proposals: [] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "hola" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("Sin propuestas.");
    expect(screen.queryByRole("button", { name: "Confirmar" })).not.toBeInTheDocument();
  });

  it("restores only the latest assistant's recommended actions from history", async () => {
    const reference = { cid: 702, name: "Ethanol", source: "https://pubchem.ncbi.nlm.nih.gov/compound/702", properties: { SMILES: "CCO" } };
    mockGet.mockResolvedValue({ messages: [
      { role: "assistant", content: "Anterior", references: [reference], suggested_actions: [{ kind: "verify_drawing", cid: 702, text: "Verificar dibujo" }] },
      { role: "user", content: "hazlo" },
      { role: "assistant", content: "Comprobado", references: [reference], suggested_actions: [{ kind: "compare_with_moldesign", cid: 702, text: "Comparar con MolDesign" }] },
    ], pending_references: [] });
    renderChat({ openConversation: { id: "saved-actions", seq: 1 } });
    await screen.findByText("Comprobado");
    expect(screen.getByRole("button", { name: "Comparar con MolDesign" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Verificar dibujo" })).not.toBeInTheDocument();
  });
  it("shows source choices and records only the user's selection", async () => {
    mockList.mockResolvedValue([]);
    mockSelectPubchem.mockResolvedValue({ text: "Seleccionaste Aspirin." });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => {
        onEvent({ type: "conversation", id: "conversation-1" });
        onEvent({ type: "result", result: { text: "Coincidencias", used_llm: true, latency_ms: 1, verified_values: [], evidence: [], references: [
          { cid: 2244, name: "Aspirin", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2244" },
          { cid: 2245, name: "Otra", source: "https://pubchem.ncbi.nlm.nih.gov/compound/2245" }] } });
      });
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "busca aspirina en PubChem" } });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByRole("link", { name: /Aspirin/ })).toHaveAttribute("href", "https://pubchem.ncbi.nlm.nih.gov/compound/2244");
    expect(mockSelectPubchem).not.toHaveBeenCalled();
    fireEvent.click(screen.getAllByRole("button", { name: "Seleccionar" })[0]);
    await screen.findByText("Seleccionaste Aspirin.");
    expect(mockSelectPubchem).toHaveBeenCalledWith("test-token", "conversation-1", 2244);
  });
  it("filling a voice transcription into the composer never resends the previous message", async () => {
    mockList.mockResolvedValue([]);
    mockStartVoice.mockResolvedValue({ stop: vi.fn().mockResolvedValue(new Blob(["audio"])) });
    mockTranscribeVoice.mockResolvedValue("texto transcrito");
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "respuesta anterior", used_llm: true, latency_ms: 1, verified_values: [], evidence: [] } }));
      return () => {};
    });
    renderChat();
    const box = screen.getByPlaceholderText(/pregunta/i) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "mensaje anterior" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("respuesta anterior");
    fireEvent.click(screen.getByRole("button", { name: /grabar/i }));
    await screen.findByRole("button", { name: /detener grabación/i });
    fireEvent.click(screen.getByRole("button", { name: /detener grabación/i }));
    await waitFor(() => expect(box.value).toBe("texto transcrito"));
    fireEvent.change(box, { target: { value: "" } });
    expect(mockStream).toHaveBeenCalledTimes(1);
  });
  it("streams live voice transcription into the composer while recording without duplicating prefix", async () => {
    mockList.mockResolvedValue([]);
    mockStreamVoiceStart.mockResolvedValue({ session_id: "sid-chat-live", lang: "es" });
    const holder: { emit?: (pcm: Int16Array) => void } = {};
    mockStartLiveVoice.mockImplementation(async (onChunk: (pcm: Int16Array) => void) => {
      holder.emit = onChunk;
      return { stop: vi.fn().mockResolvedValue(new Int16Array(0)) };
    });
    mockStreamVoicePush
      .mockResolvedValueOnce({ text: "evalúa ibuprofeno", raw_text: "evalua ibuprofeno", committed: "", partial: "evalua ibuprofeno", lang: "es", done: false })
      .mockResolvedValueOnce({ text: "evalúa ibuprofeno en MolChat", raw_text: "evalua ibuprofeno en molchat", committed: "", partial: "evalua ibuprofeno en molchat", lang: "es", done: false });
    mockStreamVoiceFinish.mockResolvedValue({ text: "evalúa ibuprofeno en MolChat ahora", lang: "es", done: true });

    renderChat();
    const box = screen.getByPlaceholderText(/pregunta/i) as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "Por favor" } });
    fireEvent.click(screen.getByRole("button", { name: /grabar/i }));
    await screen.findByRole("button", { name: /detener grabación/i });

    await act(async () => {
      holder.emit?.(new Int16Array([10, 20, 30]));
    });
    await waitFor(() => expect(box.value).toBe("Por favor evalúa ibuprofeno"));

    await act(async () => {
      holder.emit?.(new Int16Array([40, 50, 60]));
    });
    await waitFor(() => expect(box.value).toBe("Por favor evalúa ibuprofeno en MolChat"));

    fireEvent.click(screen.getByRole("button", { name: /detener grabación/i }));
    await waitFor(() => expect(box.value).toBe("Por favor evalúa ibuprofeno en MolChat ahora"));
    expect(mockStream).not.toHaveBeenCalled();
  });
  it("does not offer a retry of the previous chat message when microphone permission fails", async () => {
    mockList.mockResolvedValue([]);
    mockStartVoice.mockRejectedValue(new DOMException("denied", "NotAllowedError"));
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "result", result: { text: "hola", used_llm: true, latency_ms: 1, verified_values: [], evidence: [] } }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "mensaje anterior" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("hola");
    fireEvent.click(screen.getByRole("button", { name: /grabar/i }));
    await screen.findByText(/no se permitió el acceso al micrófono/i);
    expect(screen.queryByText("Reintentar")).not.toBeInTheDocument();
    expect(mockStream).toHaveBeenCalledTimes(1);
  });
  it("hides the microphone while dictation is off, not granted, or without a motor", () => {
    mockList.mockResolvedValue([]);
    renderChat({ voiceAvailable: false });
    expect(screen.queryByRole("button", { name: /grabar/i })).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(/pregunta/i)).toBeInTheDocument();
    cleanup();
    renderChat();
    expect(screen.getByRole("button", { name: /grabar/i })).toBeInTheDocument();
  });
  it("reports the actual host result for a case request", async () => {
    mockList.mockResolvedValue([]);
    mockCreateCase.mockResolvedValue("created");
    mockReportCase.mockResolvedValue({ accepted: true });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (event: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "case_create", request_id: "case-id", name: "holamundo" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: 'crea el caso "holamundo"' } });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() => expect(mockCreateCase).toHaveBeenCalledWith("case-id", "holamundo"));
    await waitFor(() => expect(mockReportCase).toHaveBeenCalledWith("test-token", "case-id", "created"));
  });
  it("relays the requested SMILES and the host's actual confirmation", async () => {
    mockList.mockResolvedValue([]);
    mockLoadSmiles.mockResolvedValue("applied");
    mockReportSmiles.mockResolvedValue({ accepted: true });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (event: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "case_smiles", request_id: "smiles-id", case_name: "prueba", smiles: "CCO" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "carga CCO" } });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() => expect(mockLoadSmiles).toHaveBeenCalledWith("smiles-id", "prueba", "CCO"));
    await waitFor(() => expect(mockReportSmiles).toHaveBeenCalledWith("test-token", "smiles-id", "applied"));
  });
  it("relays the editor snapshot and its revision without displaying the molfile", async () => {
    mockList.mockResolvedValue([]);
    mockReadEditor.mockResolvedValue({ status: "ok", molfile: "private molfile", revision: "1:2" });
    mockReportEditor.mockResolvedValue({ accepted: true });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (event: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "editor_read", request_id: "read-id", case_name: "prueba", operation: "snapshot", revision: "-" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "verifica" } });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() => expect(mockReadEditor).toHaveBeenCalledWith("read-id", "prueba", "snapshot", "-"));
    await waitFor(() => expect(mockReportEditor).toHaveBeenCalledWith("test-token", "read-id", { status: "ok", molfile: "private molfile", revision: "1:2" }));
    expect(screen.queryByText("private molfile")).not.toBeInTheDocument();
  });
  it("relays the receptor assignment and reports the actual host result", async () => {
    mockList.mockResolvedValue([]);
    mockAssignReceptor.mockResolvedValue("locked");
    mockReportReceptor.mockResolvedValue({ accepted: true });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (event: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "case_receptor", request_id: "receptor-id", case_name: "prueba", pdb_id: "7E2Y" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "asigna 7E2Y" } });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() => expect(mockAssignReceptor).toHaveBeenCalledWith("receptor-id", "prueba", "7E2Y"));
    await waitFor(() => expect(mockReportReceptor).toHaveBeenCalledWith("test-token", "receptor-id", "locked"));
  });
  it("relays evaluation requests and the task accepted by the host", async () => {
    mockList.mockResolvedValue([]);
    mockEvaluate.mockResolvedValue({ status: "started", task_id: "task-123" });
    mockReportEvaluation.mockResolvedValue({ accepted: true });
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (event: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "case_evaluation", request_id: "run-id", case_name: "prueba2" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "evalúa prueba2" } });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() => expect(mockEvaluate).toHaveBeenCalledWith("run-id", "prueba2"));
    await waitFor(() => expect(mockReportEvaluation).toHaveBeenCalledWith("test-token", "run-id", { status: "started", task_id: "task-123" }));
  });
  it("keeps the chat toolbar focused on New conversation while History lives in its own tab", async () => {
    renderChat();
    expect(screen.getByRole("button", { name: /nueva conversación/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /mostrar historial/i })).not.toBeInTheDocument();
  });
  it("shows retry after a failed turn and resends once", async () => {
    mockStream.mockImplementation(
      (
        _token: string,
        _body: unknown,
        _onEvent: (event: Record<string, unknown>) => void,
        onError: (error: Error) => void,
      ) => {
        queueMicrotask(() => onError(new Error("sidecar caído")));
        return () => {};
      },
    );
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), {
      target: { value: "hola" },
    });
    fireEvent.click(screen.getByText("Enviar"));
    await waitFor(() =>
      expect(screen.getByText("Reintentar")).toBeInTheDocument(),
    );
    expect(mockStream).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByText("Reintentar"));
    await waitFor(() => expect(mockStream).toHaveBeenCalledTimes(2));
    // The failed user text is resent verbatim, not duplicated in the input.
    const echoes = screen.getAllByText("hola");
    expect(echoes.length).toBe(2); // one message per attempt, both visible
  });
});

describe("Chat composer and following the conversation", () => {
  beforeEach(() => { mockList.mockReset(); mockGet.mockReset(); mockStream.mockReset(); mockList.mockResolvedValue([]); });
  const answer = (text: string) => mockStream.mockImplementation((_t: string, _b: unknown, onEvent: (e: Record<string, unknown>) => void) => {
    queueMicrotask(() => onEvent({ type: "result", result: { text, used_llm: true, latency_ms: 1, verified_values: [], evidence: [] } }));
    return () => {};
  });

  it("Enter sends, Shift+Enter writes a new line, and the box is a multi-line field", async () => {
    answer("listo");
    renderChat();
    const box = screen.getByPlaceholderText(/pregunta/i);
    expect(box.tagName).toBe("TEXTAREA");
    fireEvent.change(box, { target: { value: "primera línea" } });
    fireEvent.keyDown(box, { key: "Enter", shiftKey: true });
    expect(mockStream).not.toHaveBeenCalled();
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText("listo");
    expect(mockStream).toHaveBeenCalledTimes(1);
  });

  it("follows new messages at the bottom, but not while the person reads something higher up", async () => {
    answer("primera respuesta");
    renderChat();
    const list = document.querySelector("ol.messages") as HTMLOListElement;
    let top = 0;
    Object.defineProperty(list, "scrollHeight", { configurable: true, get: () => 1000 });
    Object.defineProperty(list, "clientHeight", { configurable: true, get: () => 300 });
    Object.defineProperty(list, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = v; } });
    const box = screen.getByPlaceholderText(/pregunta/i);
    fireEvent.change(box, { target: { value: "hola" } });
    fireEvent.keyDown(box, { key: "Enter" });
    await screen.findByText("primera respuesta");
    expect(top).toBe(1000); // followed to the newest message
    top = 100; fireEvent.scroll(list); // the person scrolls up to read
    answer("segunda respuesta");
    fireEvent.change(box, { target: { value: "otra" } });
    fireEvent.click(screen.getByText("Enviar")); // sending is a deliberate return to the bottom
    await screen.findByText("segunda respuesta");
    expect(top).toBe(1000);
    // an answer that arrives while the person reads higher up does not pull the view down; a button offers to go there
    let deliver: () => void = () => {};
    mockStream.mockImplementation((_t: string, _b: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      deliver = () => onEvent({ type: "result", result: { text: "tercera", used_llm: true, latency_ms: 1, verified_values: [], evidence: [] } });
      return () => {};
    });
    fireEvent.change(box, { target: { value: "y otra" } });
    fireEvent.keyDown(box, { key: "Enter" });
    top = 100; fireEvent.scroll(list);
    act(() => deliver());
    await screen.findByText("tercera");
    expect(top).toBe(100);
    fireEvent.click(screen.getByText("↓ Mensajes nuevos"));
    expect(top).toBe(1000);
    expect(screen.queryByText("↓ Mensajes nuevos")).not.toBeInTheDocument();
  });

  it("fills the composer directly from voice dictation without an extra confirmation modal, even when embedded", async () => {
    const originalParent = window.parent;
    Object.defineProperty(window, "parent", { configurable: true, value: {} });
    try {
      const stop = vi.fn().mockResolvedValue(new Blob(["raw"], { type: "audio/webm" }));
      mockStartVoice.mockResolvedValue({ stop });
      mockTranscribeVoice.mockResolvedValue("Abre el caso 1VMAT en MolDesign con ibuprofeno");
      renderChat();
      const mic = screen.getByRole("button", { name: strings("es")["voice.record"] });
      fireEvent.click(mic);
      await waitFor(() => expect(mic).toHaveAttribute("aria-pressed", "true"));
      fireEvent.click(mic);
      const box = screen.getByPlaceholderText(/pregunta/i) as HTMLTextAreaElement;
      await waitFor(() => expect(box.value).toBe("Abre el caso 1VMAT en MolDesign con ibuprofeno"));
      expect(screen.queryByRole("group", { name: strings("es")["voice.confirm"] })).not.toBeInTheDocument();
      expect(mockStream).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, "parent", { configurable: true, value: originalParent });
    }
  });

  it("opens the microphone permission dialog when voice is supported but not yet granted, and starts recording after approval", async () => {
    mockStartVoice.mockReset();
    mockStartLiveVoice.mockReset();
    mockStreamVoiceStart.mockReset();
    mockList.mockResolvedValue([]);
    const stop = vi.fn().mockResolvedValue(new Blob(["raw"], { type: "audio/webm" }));
    mockStartVoice.mockResolvedValue({ stop });
    mockStreamVoiceStart.mockRejectedValue(new Error("no stream"));
    let enabled = false;
    let rerenderFn: (ui: ReactElement) => void = () => {};
    const onRequestVoiceEnabled = vi.fn(async (next: boolean) => {
      enabled = next;
      rerenderFn(
        <Chat
          token="test-token"
          lang="es"
          t={(key) => strings("es")[key]}
          voiceSupported={true}
          voiceEnabled={enabled}
          voiceStt="local"
          onRequestVoiceEnabled={onRequestVoiceEnabled}
          onSessionInvalid={() => {}}
        />,
      );
    });
    const view = render(
      <Chat
        token="test-token"
        lang="es"
        t={(key) => strings("es")[key]}
        voiceSupported={true}
        voiceEnabled={false}
        voiceStt="local"
        onRequestVoiceEnabled={onRequestVoiceEnabled}
        onSessionInvalid={() => {}}
      />,
    );
    rerenderFn = view.rerender;

    const mic = screen.getByRole("button", { name: strings("es")["voice.requestPermission"] });
    fireEvent.click(mic);

    // Dialog explains what granting permission means; microphone is NOT opened yet.
    const dialog = screen.getByTestId("voice-permission-dialog");
    expect(dialog).toBeInTheDocument();
    expect(dialog).toHaveTextContent(/100 % local en este equipo/);
    expect(mockStartVoice).not.toHaveBeenCalled();
    expect(onRequestVoiceEnabled).not.toHaveBeenCalled();

    // Approving persists permission, closes the dialog, and starts recording immediately.
    fireEvent.click(screen.getByRole("button", { name: strings("es")["voice.permAllow"] }));
    await waitFor(() => expect(onRequestVoiceEnabled).toHaveBeenCalledWith(true));
    await waitFor(() => expect(screen.queryByTestId("voice-permission-dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(mockStartVoice).toHaveBeenCalledTimes(1));
  });

  it("does not flash a generic sidecar error banner when a late host report gets 404 after expiry", async () => {
    mockList.mockResolvedValue([]);
    mockCreateCase.mockResolvedValue({ status: "created" });
    mockReportCase.mockRejectedValue(new ApiError(404, "solicitud no encontrada"));
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => {
        onEvent({ type: "case_create", request_id: "late-id", name: "Aspirina" });
        onEvent({ type: "host_action_expired", request_id: "late-id" });
        onEvent({
          type: "result",
          result: { text: "No pude confirmar el resultado.", used_llm: true, latency_ms: 10, verified_values: [], evidence: [] },
        });
      });
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "crea caso" } });
    fireEvent.click(screen.getByText("Enviar"));
    await screen.findByText("No pude confirmar el resultado.");
    await waitFor(() => expect(mockReportCase).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(strings("es")["error.generic"])).not.toBeInTheDocument();
  });

  it("still shows a sidecar error banner on unexpected 500 failure when reporting host result", async () => {
    mockList.mockResolvedValue([]);
    mockCreateCase.mockResolvedValue({ status: "created" });
    mockReportCase.mockRejectedValue(new ApiError(500, "error interno"));
    mockStream.mockImplementation((_token: string, _body: unknown, onEvent: (e: Record<string, unknown>) => void) => {
      queueMicrotask(() => onEvent({ type: "case_create", request_id: "err-id", name: "Aspirina" }));
      return () => {};
    });
    renderChat();
    fireEvent.change(screen.getByPlaceholderText(/pregunta/i), { target: { value: "crea caso" } });
    fireEvent.click(screen.getByText("Enviar"));
    expect(await screen.findByText(strings("es")["error.generic"])).toBeInTheDocument();
  });
});
