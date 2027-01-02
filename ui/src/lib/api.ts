/** Sidecar API client: same origin, Bearer session, JSON errors as ApiError. */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export interface Evidence {
  tool: string;
  label: string;
  epistemic_class: string;
  source: string;
  values: Record<string, string>;
  error: string | null;
  methods?: Record<string, string>;
  structure?: {
    input_smiles: string;
    canonical_smiles: string;
    identity: "same" | "changed" | "unverified";
    verifier?: string | null;
    warnings?: string[];
    pubchem_cid?: number;
    pubchem_source?: string;
  };
}

export interface PubChemReference {
  cid: number;
  name: string;
  source: string;
  provider?: string;
  external_id?: string;
  properties?: Record<string, string | number>;
  properties_available?: boolean;
}

export interface ActivityStep {
  id: string;
  tool: string;
  status: string;
  detail?: string;
  duration_ms?: number;
}

export interface TurnNotebookRef {
  id: string;
  files: string[];
}

export interface TurnResult {
  text: string;
  intent: string;
  evidence: Evidence[];
  latency_ms: number;
  used_llm: boolean;
  verified_values: number[];
  references?: PubChemReference[];
  comparison_cids?: number[];
  suggested_actions?: SuggestedAction[];
  action_proposals?: ActionProposal[];
  workflow_proposals?: unknown;
  steps?: ActivityStep[];
  notebook?: TurnNotebookRef;
}

/** An iteration the model proposed: one approval runs the whole plan. `digest` binds the click to exactly this plan. */
export interface WorkflowProposal {
  id: string;
  kind: "iteration";
  digest: string;
  title: string;
  lines: string[];
  molecules: string[];
  /** The steps this plan has, in order, for the timeline. Older sidecars do not send it. */
  steps?: TimelineStep[];
  /** Whether this iteration has a cutoff threshold in kcal/mol (false = evaluate all without cutoff). */
  has_threshold?: boolean;
}

export type TimelineStep = "case" | "receptor" | "molecules" | "moldex" | "video" | "preparation" | "deliverable";

/** An action the model proposed and the person has not confirmed. Never carries a path or a session. */
export interface ActionProposal {
  id: string;
  kind:
    | "save_moldex"
    | "molcy_video"
    | "molcy_photos"
    | "selectivity_panel"
    | "batch_screening"
    | "export_dossier"
    | "target_variant"
    | "import_external_receptor";
  title: string;
  lines: string[];
  saves_first?: boolean;
}

export interface ActionOutcome {
  status: string;
  message?: string;
  job_id?: string;
  batch_id?: string;
  cohort_id?: string;
  filename?: string;
  download_available?: boolean;
}

export interface HostBatchPreparation {
  id: string;
  state: "running" | "done" | "cancelled";
  spec?: { target_pdb_id: string; molecules: { name: string; smiles: string }[] };
  outcome?: ActionOutcome | null;
}

export interface ActionResolution {
  id: string;
  state: "done" | "cancelled";
  outcome: ActionOutcome | null;
}

export interface SuggestedAction {
  kind: "general" | "compare_with_moldesign" | "verify_drawing";
  text: string;
  cid?: number;
}

export interface ConversationSummary {
  id: string;
  summary: string;
  updated_at: number;
  message_count: number;
}

export interface HarnessJob {
  id: string;
  conversation_id: string;
  state: string;
  steps: { id: string; tool: string; status: string; detail?: string }[];
  created_at: number;
  updated_at: number;
}

export interface PlanStep {
  id: string;
  capability: string;
  arguments: Record<string, unknown>;
  rationale: string;
}

export interface Plan {
  goal: string;
  steps: PlanStep[];
  planner: string;
  schema: string;
}

export interface CatalogEntry {
  name: string;
  description: string;
  risk: string;
  epistemic_class: string;
}

export interface SavedPlanParams {
  case_mode?: "existing" | "new";
  case_name?: string;
  pdb_id?: string;
  receptor_name?: string;
  ligands?: string[];
  threshold_kcal?: number;
  stop?: "first" | "all";
  save?: boolean;
  video?: boolean;
  photos?: boolean;
  preparation?: boolean;
  package?: boolean;
  prompt?: string;
}

export interface SavedPlan {
  id: string;
  name: string;
  description: string;
  kind: "iteration" | "comparison" | "template";
  params: SavedPlanParams;
  created_at: number;
  updated_at: number;
}

export interface ProviderSummary {
  hosted: boolean;
  active: { id: string; name: string; model: string; remote: boolean } | null;
}

export interface VoiceSettings {
  /** Dictation microphone permission is enabled in MolChat's settings. */
  enabled: boolean;
  /** The host granted `transcribe` and a speech engine is available (mic button can appear). */
  supported?: boolean;
  /** This session can dictate right now: enabled, granted by the host, and with a motor. */
  available: boolean;
  /** Why dictation cannot work at all: the host did not grant it, or there is no motor. */
  reason: "permiso" | "motor" | null;
  stt: string;
}

async function request(
  token: string,
  path: string,
  init: RequestInit = {},
): Promise<unknown> {
  const response = await fetch(path, {
    ...init,
    headers: {
      ...(init.headers ?? {}),
      Authorization: `Bearer ${token}`,
    },
  });
  if (!response.ok) {
    let message = `HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // Keep the generic message.
    }
    throw new ApiError(response.status, message);
  }
  const contentType = response.headers.get("content-type") ?? "";
  if (!contentType.includes("application/json")) return null;
  return (await response.json()) as unknown;
}

const postJson = (token: string, path: string, body: unknown) =>
  request(token, path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });

export const api = {
  version: async (): Promise<{ stt?: string }> => {
    const response = await fetch("/v1/version");
    if (!response.ok) return {};
    return (await response.json()) as { stt?: string };
  },
  providerSummary: (t: string) =>
    request(t, "/v1/provider-summary") as Promise<ProviderSummary>,
  catalog: (t: string) => request(t, "/v1/catalog") as Promise<CatalogEntry[]>,
  listSavedPlans: (t: string) => request(t, "/v1/saved-plans") as Promise<SavedPlan[]>,
  createSavedPlan: (
    t: string,
    body: { name: string; description?: string; kind: SavedPlan["kind"]; params: SavedPlanParams },
  ) => postJson(t, "/v1/saved-plans", body) as Promise<SavedPlan>,
  updateSavedPlan: (
    t: string,
    id: string,
    body: Partial<{ name: string; description: string; kind: SavedPlan["kind"]; params: SavedPlanParams }>,
  ) =>
    request(t, `/v1/saved-plans/${encodeURIComponent(id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }) as Promise<SavedPlan>,
  deleteSavedPlan: (t: string, id: string) =>
    request(t, `/v1/saved-plans/${encodeURIComponent(id)}`, { method: "DELETE" }),
  pubchemPermission: (t: string) => request(t, "/v1/pubchem/permission") as Promise<{ authorized: boolean; offline: boolean }>,
  /** Dictation as this session can use it: switched on, granted by the host, and with a motor. */
  getVoiceSettings: (t: string) => request(t, "/v1/settings/voice") as Promise<VoiceSettings>,
  setVoiceSettings: (t: string, enabled: boolean) =>
    request(t, "/v1/settings/voice", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ enabled }),
    }) as Promise<VoiceSettings>,
  setPubchemPermission: (t: string, grant: boolean) => request(t, "/v1/pubchem/permission", { method: grant ? "POST" : "DELETE" }) as Promise<{ authorized: boolean; offline: boolean }>,
  networkPermission: (
    t: string,
    service: "pubchem" | "chembl" | "rcsb" | "rcsb-datos" | "rcsb-archivos" | "alphafold",
  ) =>
    request(t, `/v1/network/permissions/${encodeURIComponent(service)}`) as Promise<{ authorized: boolean; offline: boolean }>,
  setNetworkPermission: (
    t: string,
    service: "pubchem" | "chembl" | "rcsb" | "rcsb-datos" | "rcsb-archivos" | "alphafold",
    grant: boolean,
  ) =>
    request(t, `/v1/network/permissions/${encodeURIComponent(service)}`, { method: grant ? "POST" : "DELETE" }) as Promise<{ authorized: boolean; offline: boolean }>,
  selectPubchem: (t: string, conversation: string, cid: number) =>
    postJson(t, `/v1/conversations/${encodeURIComponent(conversation)}/pubchem-selection`, { cid }) as Promise<{ text: string }>,
  reportCaseResult: (t: string, id: string, result: import("./caseHost").CaseStatus | import("./caseHost").CaseResult) =>
    postJson(t, `/v1/case-requests/${encodeURIComponent(id)}/result`, typeof result === "string" ? { status: result } : result),
  reportCasesResult: (t: string, id: string, result: { status: "ok" | "unavailable"; cases?: { id: string; name: string }[] }) =>
    postJson(t, `/v1/cases-requests/${encodeURIComponent(id)}/result`, result),
  reportSmilesResult: (t: string, id: string, result: import("./smilesHost").SmilesStatus | import("./smilesHost").SmilesResult) =>
    postJson(t, `/v1/smiles-requests/${encodeURIComponent(id)}/result`, typeof result === "string" ? { status: result } : result),
  reportReceptorResult: (t: string, id: string, result: import("./receptorHost").ReceptorStatus | import("./receptorHost").ReceptorResult) =>
    postJson(t, `/v1/receptor-requests/${encodeURIComponent(id)}/result`, typeof result === "string" ? { status: result } : result),
  reportEvaluationResult: (t: string, id: string, result: import("./evaluationHost").EvaluationResult) =>
    postJson(t, `/v1/evaluation-requests/${encodeURIComponent(id)}/result`, result),
  reportMolcyResult: (t: string, id: string, result: import("./molcyHost").MolcyResult) =>
    postJson(t, `/v1/molcy-requests/${encodeURIComponent(id)}/result`, result),
  reportCaseStatusResult: (t: string, id: string, result: import("./caseStatusHost").CaseStatusResult) =>
    postJson(t, `/v1/case-status-requests/${encodeURIComponent(id)}/result`, result),
  reportPreparationResult: (t: string, id: string, result: import("./preparationHost").PreparationResult) =>
    postJson(t, `/v1/preparation-requests/${encodeURIComponent(id)}/result`, result),
  reportEditorResult: (t: string, id: string, result: { status: string; molfile?: string; revision?: string }) =>
    postJson(t, `/v1/editor-requests/${encodeURIComponent(id)}/result`, result),
  confirmAction: (t: string, id: string) =>
    postJson(t, `/v1/actions/${encodeURIComponent(id)}/confirm`, {}) as Promise<ActionResolution>,
  prepareHostAction: (t: string, id: string) =>
    postJson(t, `/v1/actions/${encodeURIComponent(id)}/prepare-host`, {}) as Promise<HostBatchPreparation>,
  completeHostAction: (t: string, id: string, result: import("./batchHost").BatchHostResult) =>
    postJson(t, `/v1/actions/${encodeURIComponent(id)}/complete-host`, result) as Promise<ActionResolution>,
  cancelAction: (t: string, id: string) =>
    postJson(t, `/v1/actions/${encodeURIComponent(id)}/cancel`, {}) as Promise<ActionResolution>,
  actionFile: async (t: string, id: string): Promise<Blob> => {
    const response = await fetch(`/v1/actions/${encodeURIComponent(id)}/file`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!response.ok) throw new ApiError(response.status, `HTTP ${response.status}`);
    return response.blob();
  },
  createConversation: (t: string) =>
    postJson(t, "/v1/conversations", {}) as Promise<{ id: string }>,
  listConversations: (t: string) =>
    request(t, "/v1/conversations") as Promise<ConversationSummary[]>,
  listHarnessJobs: (t: string) => request(t, "/v1/harness-jobs") as Promise<HarnessJob[]>,
  getConversation: (t: string, id: string) =>
    request(t, `/v1/conversations/${id}`) as Promise<{
      messages: {
        role: string;
        content: string;
        references?: PubChemReference[];
        evidence?: Evidence[];
        comparison_cids?: number[];
        suggested_actions?: SuggestedAction[];
        steps?: ActivityStep[];
        latency_ms?: number;
        notebook?: TurnNotebookRef;
      }[];
      pending_references?: PubChemReference[];
    }>,
  deleteConversation: (t: string, id: string) =>
    request(t, `/v1/conversations/${id}`, { method: "DELETE" }),
  proposePlan: (t: string, goal: string) =>
    postJson(t, "/v1/plans", { goal }) as Promise<{ plan: Plan; digest: string }>,
  submitExecution: (
    t: string,
    plan: Plan,
    approval?: { approval_digest: string; approved_steps: string[] },
  ) =>
    postJson(t, "/v1/executions", { plan, ...approval }) as Promise<{
      id: string;
      digest: string;
      state: string;
    }>,
  getExecution: (t: string, id: string) =>
    request(t, `/v1/executions/${id}`) as Promise<{
      id: string;
      digest: string;
      state: string;
      report: Record<string, unknown> | null;
    }>,
  cancelExecution: (t: string, id: string) =>
    postJson(t, `/v1/executions/${id}/cancel`, {}) as Promise<{
      cancelled: boolean;
      detail: string;
    }>,
  transcribe: async (t: string, audio: Blob, lang: string, conversationId?: string): Promise<string> => {
    const query = conversationId
      ? `/v1/transcribe?lang=${encodeURIComponent(lang)}&conversation_id=${encodeURIComponent(conversationId)}`
      : `/v1/transcribe?lang=${encodeURIComponent(lang)}`;
    const payload = (await request(t, query, {
      method: "POST",
      headers: { "Content-Type": "audio/wav" },
      body: audio,
    })) as { text: string };
    return payload.text;
  },
  startTranscribeStream: (t: string, lang: string, conversationId?: string) =>
    postJson(t, "/v1/transcribe/stream", {
      lang,
      ...(conversationId ? { conversation_id: conversationId } : {}),
    }) as Promise<{ session_id: string; lang: string }>,
  pushTranscribeChunk: (t: string, sessionId: string, pcm16: Int16Array) => {
    const body = new Blob([
      pcm16.buffer.slice(pcm16.byteOffset, pcm16.byteOffset + pcm16.byteLength) as ArrayBuffer,
    ], { type: "application/octet-stream" });
    return request(t, `/v1/transcribe/stream/${encodeURIComponent(sessionId)}/chunk`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body,
    }) as Promise<{
      text: string;
      raw_text: string;
      committed: string;
      partial: string;
      lang: string;
      done: boolean;
    }>;
  },
  finishTranscribeStream: (t: string, sessionId: string, trailingPcm?: Int16Array) => {
    const body = trailingPcm && trailingPcm.length > 0
      ? new Blob([
          trailingPcm.buffer.slice(
            trailingPcm.byteOffset,
            trailingPcm.byteOffset + trailingPcm.byteLength,
          ) as ArrayBuffer,
        ], { type: "application/octet-stream" })
      : new Blob([], { type: "application/octet-stream" });
    return request(t, `/v1/transcribe/stream/${encodeURIComponent(sessionId)}/finish`, {
      method: "POST",
      headers: { "Content-Type": "application/octet-stream" },
      body,
    }) as Promise<{
      text: string;
      raw_text?: string;
      lang: string;
      done: boolean;
    }>;
  },
  cancelTranscribeStream: (t: string, sessionId: string) =>
    request(t, `/v1/transcribe/stream/${encodeURIComponent(sessionId)}`, {
      method: "DELETE",
    }) as Promise<{ cancelled: boolean }>,
  /** The plan's current state: after it ends, the summary keeps changing while Molcy renders in the background. */
  getWorkflow: (t: string, id: string) =>
    request(t, `/v1/workflows/${encodeURIComponent(id)}`) as Promise<{ id: string; state: string; summary: unknown }>,
  cancelWorkflow: (t: string, id: string) =>
    postJson(t, `/v1/workflows/${encodeURIComponent(id)}/cancel`, {}) as Promise<{ id: string; state: string }>,
  /** A file the finished plan produced (notebook, ZIP), as a Blob: the session travels in the header, never in a URL. */
  workflowFile: async (t: string, id: string, name: string): Promise<Blob> => {
    const response = await fetch(`/v1/workflows/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!response.ok) throw new ApiError(response.status, `HTTP ${response.status}`);
    return response.blob();
  },
  /** A chat-turn analysis notebook (PDF or Markdown), as a Blob. */
  turnNotebookFile: async (t: string, id: string, name: string): Promise<Blob> => {
    const response = await fetch(`/v1/notebooks/${encodeURIComponent(id)}/files/${encodeURIComponent(name)}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    if (!response.ok) throw new ApiError(response.status, `HTTP ${response.status}`);
    return response.blob();
  },
  revoke: (t: string) => postJson(t, "/v1/session/revoke", {}),
};

/** Approve an iteration and follow it: the same event stream a chat turn uses, so the host's actions arrive on it. */
export function runWorkflow(
  token: string,
  id: string,
  digest: string,
  onEvent: (event: Record<string, unknown>) => void,
  onError: (error: Error) => void,
): () => void {
  return openSsePost(token, `/v1/workflows/${encodeURIComponent(id)}/run`, { digest }, onEvent, onError);
}

/** Open an SSE POST stream; returns an aborter. Events flow to onEvent. */
export function openChatStream(
  token: string,
  body: { text: string; conversation_id?: string; lang?: string; execution_mode?: "review" | "assisted" | "turbo" },
  onEvent: (event: Record<string, unknown>) => void,
  onError: (error: Error) => void,
): () => void {
  return openSsePost(token, "/v1/chat", body, onEvent, onError);
}

function openSsePost(
  token: string,
  path: string,
  body: Record<string, unknown>,
  onEvent: (event: Record<string, unknown>) => void,
  onError: (error: Error) => void,
): () => void {
  const controller = new AbortController();
  (async () => {
    try {
      const response = await fetch(path, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "text/event-stream",
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        let message = `HTTP ${response.status}`;
        try {
          const payload = (await response.json()) as { error?: string };
          if (payload.error) message = payload.error;
        } catch {
          // Keep the generic message.
        }
        onError(new ApiError(response.status, message));
        return;
      }
      const { createSseParser } = await import("./sse");
      const parser = createSseParser();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const event of parser.push(decoder.decode(value, { stream: true }))) {
          onEvent(event);
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  })();
  return () => controller.abort();
}

/** Open an SSE GET stream (execution snapshots); returns an aborter. */
export function openEventStream(
  token: string,
  path: string,
  onEvent: (event: Record<string, unknown>) => void,
  onError: (error: Error) => void,
): () => void {
  const controller = new AbortController();
  (async () => {
    try {
      const response = await fetch(path, {
        headers: { Authorization: `Bearer ${token}`, Accept: "text/event-stream" },
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        onError(new ApiError(response.status, `HTTP ${response.status}`));
        return;
      }
      const { createSseParser } = await import("./sse");
      const parser = createSseParser();
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        for (const event of parser.push(decoder.decode(value, { stream: true }))) {
          onEvent(event);
        }
      }
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      onError(error instanceof Error ? error : new Error(String(error)));
    }
  })();
  return () => controller.abort();
}
