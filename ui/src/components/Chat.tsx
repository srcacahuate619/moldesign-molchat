import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  api,
  openChatStream,
  type ActionProposal,
  type ActivityStep,
  type Evidence,
  type PubChemReference,
  type SuggestedAction,
  type TurnNotebookRef,
  type TurnResult,
  type WorkflowProposal,
} from "../lib/api";
import type { StringKey } from "../lib/i18n";
import type { ExecutionMode } from "../lib/hostSession";
import ActionProposalCard, { validProposals } from "./ActionProposalCard";
import IterationCard, { validWorkflows } from "./IterationCard";
import { ActivitySummary, LiveActivityCard, toolLabel } from "./LiveActivity";
import { newNoticeId, notifyHost } from "../lib/hostNotify";
import { reportStatus } from "../lib/hostStatus";
import EvidenceBlock from "./EvidenceBlock";
import MessageText from "./MessageText";
import PropertyComparison from "./PropertyComparison";
import VoiceButton from "./VoiceButton";
import { createCaseInHost } from "../lib/caseHost";
import { loadSmilesInHost } from "../lib/smilesHost";
import { assignReceptorInHost } from "../lib/receptorHost";
import { evaluateCaseInHost } from "../lib/evaluationHost";
import { readEditorInHost } from "../lib/editorHost";
import { listCasesInHost } from "../lib/planHost";
import { BotIcon, PlusIcon, SendIcon } from "./Icons";

interface Message {
  role: "user" | "assistant";
  content: string;
  evidence: Evidence[];
  meta: string;
  references?: PubChemReference[];
  selectable?: boolean;
  comparisonCids?: number[];
  suggestedActions?: SuggestedAction[];
  /** Live only: a proposal lives in the sidecar's memory for minutes, so a reloaded conversation shows none. */
  proposals?: ActionProposal[];
  /** Live only, like proposals: an iteration waits for its one approval in the sidecar's memory. */
  workflows?: WorkflowProposal[];
  /** Tool trace for the completed turn (collapsible summary). */
  steps?: ActivityStep[];
  latencyMs?: number;
  /** Live only: downloadable analysis notebook (PDF/MD) for turns with tool evidence. */
  notebook?: TurnNotebookRef;
}

const ACTIVE_CONVERSATION = "molchat.activeConversation";
function rememberConversation(id: string | null) {
  try {
    if (id) sessionStorage.setItem(ACTIVE_CONVERSATION, id);
    else sessionStorage.removeItem(ACTIVE_CONVERSATION);
  } catch {
    /* Storage may be disabled; chat remains usable. */
  }
  try {
    if (id) localStorage.setItem(ACTIVE_CONVERSATION, id);
    else localStorage.removeItem(ACTIVE_CONVERSATION);
  } catch {
    /* Storage may be disabled; chat remains usable. */
  }
}
function readRememberedConversation(): string | null {
  try {
    const id = sessionStorage.getItem(ACTIVE_CONVERSATION);
    if (id) return id;
  } catch {
    /* fall through */
  }
  try {
    return localStorage.getItem(ACTIVE_CONVERSATION);
  } catch {
    return null;
  }
}

function extractSavedPlanFromWorkflow(proposal: WorkflowProposal) {
  const joined = proposal.lines.join(" ");
  const caseMatch = /[«"]([^»"]{1,80})[»"]/.exec(joined);
  const pdbMatch = /\b([0-9][A-Za-z0-9]{3})\b/.exec(joined);
  const thresholdMatch = /(-\d+(?:\.\d+)?)\s*kcal/i.exec(joined);
  return {
    name: caseMatch ? `${caseMatch[1]} (${pdbMatch?.[1] ?? "plan"})` : proposal.title.slice(0, 80),
    description: proposal.lines.slice(0, 2).join(" · ").slice(0, 280),
    kind: "iteration" as const,
    params: {
      case_name: caseMatch?.[1] ?? "caso-molchat",
      pdb_id: pdbMatch?.[1] ?? "8T69",
      ligands: proposal.molecules.slice(0, 12),
      threshold_kcal: thresholdMatch ? Number(thresholdMatch[1]) : -8.5,
      stop: "first" as const,
      save: joined.toLowerCase().includes("moldex"),
      video: joined.toLowerCase().includes("molcy"),
      preparation: /preparaci[oó]n|preparation/i.test(joined),
      package: /zip|entrega|delivery/i.test(joined),
    },
  };
}

export default function Chat({
  token,
  lang,
  t,
  executionMode = "review",
  voiceAvailable = true,
  voiceSupported,
  voiceEnabled,
  voiceStt = "local",
  onRequestVoiceEnabled,
  onRequestExecutionMode,
  openConversation,
  queuedPrompt,
  onSessionInvalid,
}: {
  token: string;
  lang: string;
  t: (key: StringKey) => string;
  executionMode?: ExecutionMode;
  /** Backwards-compatible flag: true shows the microphone as ready when voiceSupported/voiceEnabled are omitted. */
  voiceAvailable?: boolean;
  /** True when host granted `transcribe` and an STT engine exists (mic button can appear). */
  voiceSupported?: boolean;
  /** True when the user granted microphone permission (synced with Settings). */
  voiceEnabled?: boolean;
  /** Active STT engine kind (`local`, `platform`, `cloud`, `none`) for the permission explanation. */
  voiceStt?: string;
  /** Persists microphone permission on the server + desktop host and updates Settings. */
  onRequestVoiceEnabled?: (enabled: boolean) => Promise<void>;
  onRequestExecutionMode?: (mode: ExecutionMode) => void;
  openConversation?: { id: string; seq: number } | null;
  queuedPrompt?: { text: string; seq: number } | null;
  onSessionInvalid: () => void;
}) {
  const [modeMenuOpen, setModeMenuOpen] = useState(false);
  const modePickerRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!modeMenuOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (modePickerRef.current && !modePickerRef.current.contains(event.target as Node)) {
        setModeMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModeMenuOpen(false);
    };
    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [modeMenuOpen]);
  const [activeSummary, setActiveSummary] = useState<string>("");
  const activeIdRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [dictating, setDictating] = useState(false);
  const voicePrefixRef = useRef<string | null>(null);
  const [voiceReset, setVoiceReset] = useState(0);
  const [voiceStartSignal, setVoiceStartSignal] = useState(0);
  const [voicePermOpen, setVoicePermOpen] = useState(false);
  const [voicePermBusy, setVoicePermBusy] = useState(false);
  const [voicePermError, setVoicePermError] = useState(false);

  const showVoiceButton = voiceSupported ?? voiceAvailable;
  const micPermissionGranted = voiceEnabled ?? voiceAvailable;

  useEffect(() => {
    if (micPermissionGranted) {
      setVoicePermOpen(false);
      setVoicePermError(false);
    }
  }, [micPermissionGranted]);

  useEffect(() => {
    if (!voicePermOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !voicePermBusy) setVoicePermOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [voicePermOpen, voicePermBusy]);

  const grantMicrophoneAndRecord = async () => {
    if (!onRequestVoiceEnabled || voicePermBusy) return;
    setVoicePermBusy(true);
    setVoicePermError(false);
    try {
      await onRequestVoiceEnabled(true);
      setVoicePermOpen(false);
      setVoiceStartSignal((n) => n + 1);
    } catch {
      setVoicePermError(true);
    } finally {
      setVoicePermBusy(false);
    }
  };
  const [status, setStatus] = useState<string | null>(null);
  const [activitySteps, setActivitySteps] = useState<ActivityStep[]>([]);
  const [activityStartedAt, setActivityStartedAt] = useState<number>(0);
  const [error, setError] = useState<string | null>(null);
  const [lastText, setLastText] = useState<string | null>(null);
  const [downloadedKey, setDownloadedKey] = useState<string | null>(null);
  const aborter = useRef<(() => void) | null>(null);
  const list = useRef<HTMLOListElement | null>(null);
  const following = useRef(true);
  const [behind, setBehind] = useState(false);

  const toBottom = useCallback(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
    following.current = true;
    setBehind(false);
  }, []);

  const onListScroll = useCallback(() => {
    const el = list.current;
    if (!el) return;
    following.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120;
    if (following.current) setBehind(false);
  }, []);

  const box = useRef<HTMLTextAreaElement | null>(null);
  const fitBox = useCallback(() => {
    const el = box.current;
    if (!el) return;
    el.style.height = "auto";
    const needed = el.scrollHeight + el.offsetHeight - el.clientHeight;
    el.style.height = `${Math.min(needed, 200)}px`;
    el.style.overflowY = needed > 200 ? "auto" : "hidden";
  }, []);

  const restored = useRef(false);
  const handledOpenSeq = useRef(0);
  const handledPromptSeq = useRef(0);
  const selectSeq = useRef(0);
  const [loadingConv, setLoadingConv] = useState(false);
  const streaming = status !== null;

  useEffect(() => () => aborter.current?.(), []);

  const select = useCallback(
    async (id: string) => {
      const seq = ++selectSeq.current;
      aborter.current?.();
      aborter.current = null;
      setStatus(null);
      setActivitySteps([]);
      setError(null);
      setLoadingConv(true);
      activeIdRef.current = id;
      rememberConversation(id);
      try {
        const detail = await api.getConversation(token, id);
        if (seq !== selectSeq.current) return;
        const firstUser = detail.messages.find((m) => m.role === "user")?.content ?? "";
        setActiveSummary(firstUser.slice(0, 64));
        const lastAssistant = detail.messages.reduce(
          (found, m, index) => (m.role === "assistant" ? index : found),
          -1,
        );
        following.current = true;
        setBehind(false);
        setMessages(
          detail.messages.map((m, index) => ({
            role: m.role === "assistant" ? "assistant" : "user",
            content: m.content,
            evidence: m.evidence ?? [],
            meta: "",
            references:
              m.references ?? (index === lastAssistant ? detail.pending_references : undefined),
            comparisonCids: m.comparison_cids,
            suggestedActions: m.suggested_actions,
            selectable: index === lastAssistant && (detail.pending_references?.length ?? 0) > 1,
            steps: Array.isArray(m.steps) ? m.steps : undefined,
            latencyMs: typeof m.latency_ms === "number" ? m.latency_ms : undefined,
            notebook:
              m.notebook &&
              typeof m.notebook.id === "string" &&
              Array.isArray(m.notebook.files) &&
              m.notebook.files.length > 0
                ? m.notebook
                : undefined,
          })),
        );
      } catch (err) {
        if (seq !== selectSeq.current) return;
        if (err instanceof ApiError && err.status === 401) onSessionInvalid();
        else if (err instanceof ApiError && err.status === 404) {
          activeIdRef.current = null;
          rememberConversation(null);
        } else setError(t("error.generic"));
      } finally {
        if (seq === selectSeq.current) setLoadingConv(false);
      }
    },
    [token, t, onSessionInvalid],
  );

  // Restore last active conversation on mount unless a specific conversation or prompt was requested
  useEffect(() => {
    if (restored.current) return;
    restored.current = true;
    if (openConversation || queuedPrompt) return;
    const id = readRememberedConversation();
    if (id) void select(id);
  }, [select, openConversation, queuedPrompt]);

  // Open a conversation picked from the unified History tab
  useEffect(() => {
    if (!openConversation || openConversation.seq === handledOpenSeq.current) return;
    handledOpenSeq.current = openConversation.seq;
    void select(openConversation.id);
  }, [openConversation, select]);

  useEffect(() => {
    if (following.current) {
      const el = list.current;
      if (el) {
        el.scrollTop = el.scrollHeight;
        window.requestAnimationFrame(() => {
          if (following.current && list.current) {
            list.current.scrollTop = list.current.scrollHeight;
          }
        });
      }
      setBehind(false);
    } else if (messages.length > 0) {
      setBehind(true);
    }
  }, [messages, streaming, activitySteps]);
  useEffect(() => {
    fitBox();
  }, [input, fitBox]);
  useEffect(() => {
    reportStatus("chat", status ? { state: "thinking", text: status } : null);
  }, [status]);
  useEffect(() => () => reportStatus("chat", null), []);

  const send = useCallback(
    (text: string, options?: { freshConversation?: boolean }) => {
      const trimmed = text.trim();
      if (!trimmed || streaming) return;
      aborter.current?.();
      setError(null);
      setLastText(trimmed);
      const targetConvId = options?.freshConversation ? null : activeIdRef.current;
      if (options?.freshConversation) {
        activeIdRef.current = null;
        rememberConversation(null);
        setMessages([{ role: "user", content: trimmed, evidence: [], meta: "" }]);
        setActiveSummary("");
      } else {
        setMessages((prev) => [...prev, { role: "user", content: trimmed, evidence: [], meta: "" }]);
      }
      setInput("");
      // Sending ends any active dictation so its text never re-enters the next turn.
      voicePrefixRef.current = null;
      setDictating(false);
      setVoiceReset((n) => n + 1);
      setActivitySteps([]);
      setActivityStartedAt(Date.now());
      setStatus(t("chat.thinking"));
      const finish = (updater: (prev: Message[]) => Message[]) => {
        setMessages(updater);
        setStatus(null);
        setActivitySteps([]);
      };
      const expiredRequests = new Set<string>();
      const handleHostReportError = (requestId: string) => (err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          onSessionInvalid();
          return;
        }
        // 404 means the sidecar already expired or closed this host request and reported the outcome in the turn.
        if (err instanceof ApiError && err.status === 404) return;
        if (expiredRequests.has(requestId)) return;
        setError(t("error.generic"));
      };
      aborter.current = openChatStream(
        token,
        {
          text: trimmed,
          lang,
          execution_mode: executionMode,
          ...(targetConvId ? { conversation_id: targetConvId } : {}),
        },
        (event) => {
          const kind = event["type"] as string;
          if (kind === "conversation") {
            const id = event["id"] as string;
            activeIdRef.current = id;
            rememberConversation(id);
          } else if (kind === "intent") {
            setStatus(t("chat.streaming"));
          } else if (kind === "activity") {
            const phase = event["phase"] as string;
            if (phase === "thinking") {
              const stepNum = typeof event["step"] === "number" ? event["step"] : 1;
              setStatus(stepNum > 1 ? t("chat.synthesizing") : t("chat.thinking"));
            } else if (phase === "tool_start") {
              const callId = typeof event["id"] === "string" ? event["id"] : "";
              const tool = typeof event["tool"] === "string" ? event["tool"] : "";
              if (callId && tool) {
                setStatus(`${toolLabel(tool, t)}…`);
                setActivitySteps((prev) =>
                  prev.some((s) => s.id === callId)
                    ? prev
                    : [...prev, { id: callId, tool, status: "running" }],
                );
              }
            } else if (phase === "tool_args") {
              const callId = typeof event["id"] === "string" ? event["id"] : "";
              const detail = typeof event["detail"] === "string" ? event["detail"] : "";
              if (callId && detail) {
                setActivitySteps((prev) =>
                  prev.map((s) => (s.id === callId ? { ...s, detail } : s)),
                );
              }
            } else if (phase === "tool_end") {
              const callId = typeof event["id"] === "string" ? event["id"] : "";
              const stepStatus = typeof event["status"] === "string" ? event["status"] : "ok";
              const durationMs =
                typeof event["duration_ms"] === "number" ? event["duration_ms"] : undefined;
              if (callId) {
                setActivitySteps((prev) =>
                  prev.map((s) =>
                    s.id === callId
                      ? { ...s, status: stepStatus, ...(durationMs !== undefined ? { duration_ms: durationMs } : {}) }
                      : s,
                  ),
                );
              }
            } else if (phase === "verifying") {
              setStatus(t("chat.verifying"));
            }
          } else if (kind === "host_action_expired") {
            const id = event["request_id"];
            if (typeof id === "string") {
              expiredRequests.add(id);
              if (window.parent !== window) {
                window.parent.postMessage(
                  { type: "molchat-host-message", kind: "cancel_pending_action", request_id: id },
                  "*",
                );
              }
            }
          } else if (kind === "case_create") {
            const id = event["request_id"];
            const name = event["name"];
            if (typeof id === "string" && typeof name === "string" && !expiredRequests.has(id)) {
              void createCaseInHost(id, name)
                .then((result) => api.reportCaseResult(token, id, result))
                .catch(handleHostReportError(id));
            }
          } else if (kind === "cases_list") {
            const id = event["request_id"];
            if (typeof id === "string" && !expiredRequests.has(id)) {
              void listCasesInHost(id)
                .then((items) =>
                  api.reportCasesResult(
                    token,
                    id,
                    items ? { status: "ok", cases: items } : { status: "unavailable", cases: [] },
                  ),
                )
                .catch(handleHostReportError(id));
            }
          } else if (kind === "case_smiles") {
            const id = event["request_id"],
              name = event["case_name"],
              smiles = event["smiles"];
            if (typeof id === "string" && typeof name === "string" && typeof smiles === "string" && !expiredRequests.has(id)) {
              void loadSmilesInHost(id, name, smiles)
                .then((result) => api.reportSmilesResult(token, id, result))
                .catch(handleHostReportError(id));
            }
          } else if (kind === "case_receptor") {
            const id = event["request_id"],
              name = event["case_name"],
              pdbId = event["pdb_id"];
            if (typeof id === "string" && typeof name === "string" && typeof pdbId === "string" && !expiredRequests.has(id)) {
              void assignReceptorInHost(id, name, pdbId)
                .then((result) => api.reportReceptorResult(token, id, result))
                .catch(handleHostReportError(id));
            }
          } else if (kind === "case_evaluation") {
            const id = event["request_id"],
              name = event["case_name"];
            if (typeof id === "string" && typeof name === "string" && !expiredRequests.has(id)) {
              void evaluateCaseInHost(id, name)
                .then((result) => api.reportEvaluationResult(token, id, result))
                .catch(handleHostReportError(id));
            }
          } else if (kind === "editor_read") {
            const id = event["request_id"],
              name = event["case_name"],
              operation = event["operation"],
              revision = event["revision"];
            if ([id, name, operation, revision].every((value) => typeof value === "string") && !expiredRequests.has(id as string)) {
              void readEditorInHost(
                id as string,
                name as string,
                operation as string,
                revision as string,
              )
                .then((result) => api.reportEditorResult(token, id as string, result))
                .catch(handleHostReportError(id as string));
            }
          } else if (kind === "result") {
            const result = event["result"] as TurnResult;
            const meta = [
              result.used_llm ? t("chat.usedLlm") : t("chat.deterministic"),
              `${result.latency_ms} ms`,
              result.verified_values.length > 0
                ? `${result.verified_values.length} ${t(result.verified_values.length === 1 ? "chat.verifiedOne" : "chat.verified")}`
                : "",
            ]
              .filter(Boolean)
              .join(" · ");
            finish((prev) => [
              ...prev,
              {
                role: "assistant",
                content: result.text,
                evidence: result.evidence,
                meta,
                references: result.references,
                comparisonCids: result.comparison_cids,
                suggestedActions: result.suggested_actions,
                proposals: validProposals(result.action_proposals),
                workflows: validWorkflows(result.workflow_proposals),
                selectable:
                  typeof (result as { references_selectable?: unknown }).references_selectable === "boolean"
                    ? Boolean((result as { references_selectable?: boolean }).references_selectable)
                    : (result.references?.filter((r) => r.cid > 0).length ?? 0) > 1,
                steps: Array.isArray(result.steps) ? result.steps : undefined,
                latencyMs: typeof result.latency_ms === "number" ? result.latency_ms : undefined,
                notebook:
                  result.notebook &&
                  typeof result.notebook.id === "string" &&
                  Array.isArray(result.notebook.files) &&
                  result.notebook.files.length > 0
                    ? result.notebook
                    : undefined,
              },
            ]);
          } else if (kind === "error") {
            finish((prev) => prev);
            setError((event["error"] as string) || t("error.generic"));
          }
        },
        (err) => {
          setStatus(null);
          setActivitySteps([]);
          if (err instanceof ApiError && err.status === 401) onSessionInvalid();
          else setError(err.message || t("error.generic"));
        },
      );
    },
    [token, streaming, t, onSessionInvalid, lang],
  );

  // Execute a prompt launched from a saved protocol in Plans
  useEffect(() => {
    if (!queuedPrompt || queuedPrompt.seq === handledPromptSeq.current) return;
    handledPromptSeq.current = queuedPrompt.seq;
    send(queuedPrompt.text, { freshConversation: true });
  }, [queuedPrompt, send]);

  const stop = useCallback(() => {
    aborter.current?.();
    aborter.current = null;
    setStatus(null);
    setActivitySteps([]);
    setMessages((prev) => {
      if (prev.length === 0 || prev[prev.length - 1].role !== "user") return prev;
      return [
        ...prev,
        { role: "assistant", content: t("chat.stopped"), evidence: [], meta: "" },
      ];
    });
  }, [t]);

  const saveWorkflowAsPlan = useCallback(
    (proposal: WorkflowProposal) => {
      const body = extractSavedPlanFromWorkflow(proposal);
      void api.createSavedPlan(token, body).catch(() => {
        /* Saving as reusable protocol is non-fatal */
      });
    },
    [token],
  );

  const downloadTurnNotebook = useCallback(
    async (notebookId: string, name: string) => {
      const saveAs = t(`iteration.file.${name}` as StringKey) || name;
      const safeName = saveAs.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 80) || name;
      const notice = newNoticeId();
      // Exclusive to MolDesign host (notifyHost is a no-op in public standalone mode)
      notifyHost(notice, "started", safeName);
      try {
        const blob = await api.turnNotebookFile(token, notebookId, name);
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = safeName;
        link.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 10000);
        notifyHost(notice, "done", safeName);
        const key = `${notebookId}:${name}`;
        setDownloadedKey(key);
        window.setTimeout(() => setDownloadedKey((cur) => (cur === key ? null : cur)), 2500);
      } catch (err) {
        notifyHost(notice, "failed", safeName);
        if (err instanceof ApiError && err.status === 401) onSessionInvalid();
        else setError(t("chat.notebookError"));
      }
    },
    [token, onSessionInvalid, t],
  );

  const starters = [t("chat.starter1"), t("chat.starter2"), t("chat.starter3"), t("chat.starter4")];

  return (
    <div className="chat">
      {/* Clean single-button Chat bar: History now has its own dedicated tab */}
      <div className="chat-toolbar">
        <span className="chat-active-label">
          {messages.length > 0 ? activeSummary || t("chat.activeTitle") : t("chat.new")}
        </span>
        <button
          type="button"
          className="tool-button"
          onClick={() => {
            aborter.current?.();
            activeIdRef.current = null;
            setActiveSummary("");
            rememberConversation(null);
            setMessages([]);
            setError(null);
            setStatus(null);
          }}
        >
          <PlusIcon />
          <span>{t("chat.new")}</span>
        </button>
      </div>

      <section className="chat-main">
        <ol className="messages" aria-live="polite" ref={list} onScroll={onListScroll}>
          {messages.length === 0 && !streaming && !loadingConv && (
            <li className="chat-empty">
              <span className="empty-icon">
                <BotIcon size={24} />
              </span>
              <strong>{t("app.title")}</strong>
              <p>{t("chat.empty")}</p>
              <div className="starter-list">
                {starters.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className="starter-chip"
                    onClick={() => {
                      toBottom();
                      send(prompt);
                    }}
                  >
                    <span>{prompt}</span>
                    <span className="starter-arrow" aria-hidden="true">→</span>
                  </button>
                ))}
              </div>
            </li>
          )}
          {messages.map((message, index) => {
            const splitAt =
              message.role === "assistant" && message.content.length > 400
                ? message.content.indexOf("\n\n")
                : -1;
            const summary =
              splitAt > 0 && splitAt < 350 ? message.content.slice(0, splitAt) : message.content;
            const remainder = summary !== message.content ? message.content.slice(splitAt + 2) : "";
            const comparisons = message.evidence.flatMap((item) => {
              const reference = message.references?.find(
                (ref) => ref.cid === item.structure?.pubchem_cid,
              );
              return reference &&
                (message.comparisonCids === undefined ||
                  message.comparisonCids.includes(reference.cid))
                ? [{ item, reference }]
                : [];
            });
            const actions = (message.suggestedActions ?? [])
              .filter(
                (action) =>
                  typeof action.text === "string" &&
                  action.text.trim().length > 0 &&
                  action.text.length <= 120 &&
                  !/[\x00-\x1f]/.test(action.text) &&
                  ["general", "compare_with_moldesign", "verify_drawing"].includes(action.kind) &&
                  (action.kind === "general" ||
                    message.references?.some(
                      (reference) =>
                        reference.cid === action.cid &&
                        typeof reference.properties?.SMILES === "string" &&
                        reference.properties.SMILES.length > 0,
                    )),
              )
              .slice(0, 3);
            return (
              <li key={index} className={`message ${message.role}`}>
                <p className="message-who">
                  <span>{message.role === "user" ? t("chat.you") : t("chat.molchat")}</span>
                  {message.meta && <span className="muted">{message.meta}</span>}
                </p>
                {message.role === "assistant" && message.steps && message.steps.length > 0 && (
                  <ActivitySummary steps={message.steps} latencyMs={message.latencyMs} t={t} />
                )}
                {message.evidence.length > 0 ? (
                  <>
                    <details>
                      <summary>{t("chat.evidence")}</summary>
                      {message.evidence.map((item, i) => (
                        <EvidenceBlock key={i} evidence={item} />
                      ))}
                    </details>
                    <MessageText text={summary} />
                  </>
                ) : message.role === "assistant" ? (
                  <MessageText text={summary} />
                ) : (
                  <p className="message-text">{message.content}</p>
                )}
                {remainder && (
                  <details open>
                    <summary>{t("chat.moreAnswer")}</summary>
                    <MessageText text={remainder} />
                  </details>
                )}
                {comparisons.map(({ item, reference }, i) => (
                  <PropertyComparison
                    key={`${reference.cid}-${i}`}
                    evidence={item}
                    reference={reference}
                    t={t}
                  />
                ))}
                {message.references && message.references.length > 0 && (
                  <ul>
                    {message.references.map((reference, refIdx) => (
                      <li key={reference.cid > 0 ? `cid-${reference.cid}` : `ext-${reference.source}-${refIdx}`}>
                        <a href={reference.source} target="_blank" rel="noreferrer">
                          {reference.provider
                            ? `${reference.name} · ${reference.provider}${reference.external_id ? ` ${reference.external_id}` : ""}`
                            : `${reference.name} · PubChem ${reference.cid}`}
                        </a>{" "}
                        {reference.properties && Object.keys(reference.properties).length > 0 && (
                          <details
                            open={
                              Object.values(reference.properties).filter(
                                (value) =>
                                  String(value).length >= 3 &&
                                  message.content.includes(String(value)),
                              ).length < 2
                            }
                          >
                            <summary>{t("chat.pubchemDetails")}</summary>
                            <dl className="pubchem-properties">
                              {(
                                [
                                  ["MolecularFormula", t("chat.pubchemFormula")],
                                  ["MolecularWeight", t("chat.pubchemWeight")],
                                  ["IUPACName", t("chat.pubchemIupac")],
                                  ["SMILES", t("chat.pubchemSmiles")],
                                  ["ConnectivitySMILES", t("chat.pubchemConnectivity")],
                                  ["XLogP", t("chat.pubchemXlogp")],
                                  ["TPSA", t("chat.pubchemTpsa")],
                                  ["HBondDonorCount", t("chat.pubchemDonors")],
                                  ["HBondAcceptorCount", t("chat.pubchemAcceptors")],
                                ] as const
                              ).map(
                                ([key, label]) =>
                                  reference.properties?.[key] != null &&
                                  !(
                                    key === "ConnectivitySMILES" &&
                                    reference.properties?.[key] === reference.properties?.SMILES
                                  ) && (
                                    <div key={key}>
                                      <dt>{label}</dt>
                                      <dd>
                                        {reference.properties?.[key]}
                                        {key === "MolecularWeight" ? " g/mol" : ""}
                                      </dd>
                                    </div>
                                  ),
                              )}
                            </dl>
                          </details>
                        )}
                        {reference.properties_available === false && (
                          <p>{t("chat.pubchemPartial")}</p>
                        )}
                        {message.selectable &&
                          message.references &&
                          message.references.length > 1 && (
                            <button
                              type="button"
                              className="btn-sm btn-accent-soft"
                              onClick={() => {
                                const id = activeIdRef.current;
                                if (!id) return;
                                void api
                                  .selectPubchem(token, id, reference.cid)
                                  .then((result) => {
                                    if (activeIdRef.current !== id) return;
                                    setMessages((prev) => [
                                      ...prev.map((entry) => ({ ...entry, selectable: false })),
                                      {
                                        role: "assistant",
                                        content: result.text,
                                        evidence: [],
                                        meta: "",
                                        references: [reference],
                                      },
                                    ]);
                                  })
                                  .catch(() => {
                                    setLastText(null);
                                    setError(t("error.generic"));
                                  });
                              }}
                            >
                              {t("chat.selectReference")}
                            </button>
                          )}
                      </li>
                    ))}
                  </ul>
                )}
                {message.role === "assistant" &&
                  (message.proposals ?? []).map((proposal) => (
                    <ActionProposalCard
                      key={proposal.id}
                      proposal={proposal}
                      token={token}
                      t={t}
                      executionMode={executionMode}
                      onSessionInvalid={onSessionInvalid}
                    />
                  ))}
                {message.role === "assistant" &&
                  (message.workflows ?? []).map((workflow) => (
                    <IterationCard
                      key={workflow.id}
                      proposal={workflow}
                      token={token}
                      t={t}
                      executionMode={executionMode}
                      onSessionInvalid={onSessionInvalid}
                      onSavePlan={saveWorkflowAsPlan}
                    />
                  ))}
                {message.role === "assistant" &&
                  message.notebook &&
                  (message.workflows ?? []).length === 0 && (
                  <div className="turn-notebook-bar" role="group" aria-label={t("chat.notebookPdf")}>
                    {message.notebook.files.includes("cuaderno.pdf") && (
                      <button
                        type="button"
                        className="btn-accent-soft btn-sm"
                        onClick={() => void downloadTurnNotebook(message.notebook!.id, "cuaderno.pdf")}
                      >
                        {downloadedKey === `${message.notebook.id}:cuaderno.pdf`
                          ? `✓ ${t("chat.notebookDownloaded")}`
                          : t("chat.notebookPdf")}
                      </button>
                    )}
                    {message.notebook.files.includes("cuaderno.md") && (
                      <button
                        type="button"
                        className="btn-ghost btn-sm"
                        onClick={() => void downloadTurnNotebook(message.notebook!.id, "cuaderno.md")}
                      >
                        {downloadedKey === `${message.notebook.id}:cuaderno.md`
                          ? `✓ ${t("chat.notebookDownloaded")}`
                          : t("chat.notebookMd")}
                      </button>
                    )}
                  </div>
                )}
                {message.role === "assistant" &&
                  index === messages.length - 1 &&
                  !message.selectable &&
                  actions.length > 0 && (
                    <div className="context-actions" role="group" aria-label={t("chat.actions")}>
                      {actions.map((action, actionIndex) => (
                        <button
                          key={`${actionIndex}-${action.text}`}
                          type="button"
                          disabled={streaming}
                          onClick={() => send(action.text)}
                        >
                          {action.text}
                        </button>
                      ))}
                    </div>
                  )}
              </li>
            );
          })}
          {streaming && (
            <LiveActivityCard
              headline={status ?? t("chat.thinking")}
              steps={activitySteps}
              startedAt={activityStartedAt}
              onStop={stop}
              t={t}
            />
          )}
        </ol>
        {behind && (
          <div className="jump-to-latest-bar">
            <button type="button" className="jump-to-latest" onClick={toBottom}>
              {t("chat.latest")}
            </button>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}{" "}
            {lastText && (
              <button type="button" className="btn-sm" onClick={() => send(lastText)}>
                {t("chat.retry")}
              </button>
            )}
          </p>
        )}
        {voicePermOpen && !micPermissionGranted && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="molchat-voice-perm-title"
            data-testid="voice-permission-dialog"
            className="voice-permission-dialog"
          >
            <strong id="molchat-voice-perm-title" className="voice-permission-title">
              {t("voice.permTitle")}
            </strong>
            <p className="muted voice-permission-lead">{t("voice.permLead")}</p>
            <ul className="voice-permission-list">
              <li>{t("voice.permWhen")}</li>
              <li className={voiceStt === "cloud" ? "error" : undefined}>
                {voiceStt === "cloud" ? t("voice.permPrivacyCloud") : t("voice.permPrivacyLocal")}
              </li>
              <li>{t("voice.permManualSend")}</li>
              <li>{t("voice.permRevoke")}</li>
            </ul>
            {voicePermError && (
              <p role="alert" className="error" style={{ margin: "0 0 8px", fontSize: 11.5 }}>
                {t("voice.permError")}
              </p>
            )}
            <div className="voice-permission-actions">
              <button
                type="button"
                className="btn-primary"
                disabled={voicePermBusy || !onRequestVoiceEnabled}
                onClick={() => void grantMicrophoneAndRecord()}
              >
                {t("voice.permAllow")}
              </button>
              <button
                type="button"
                className="btn-ghost"
                disabled={voicePermBusy}
                onClick={() => {
                  setVoicePermError(false);
                  setVoicePermOpen(false);
                }}
              >
                {t("voice.permCancel")}
              </button>
            </div>
          </div>
        )}
        <form
          className={dictating ? "chat-input chat-input-column is-dictating" : "chat-input chat-input-column"}
          onSubmit={(event) => {
            event.preventDefault();
            toBottom();
            send(input);
          }}
        >
          {onRequestExecutionMode && (
            <div className="mode-notch-anchor">
              <div className="mode-picker" ref={modePickerRef}>
                {modeMenuOpen && (
                  <div
                    className="mode-popover"
                    role="menu"
                    aria-label={t("permissions.title")}
                    data-testid="molchat-mode-popover"
                  >
                    <div className="mode-popover-header">{t("permissions.title")}</div>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={executionMode === "review"}
                      className={`mode-option ${executionMode === "review" ? "is-selected" : ""}`}
                      onClick={() => {
                        setModeMenuOpen(false);
                        onRequestExecutionMode("review");
                      }}
                    >
                      <span className="mode-option-icon" aria-hidden="true">🔒</span>
                      <span className="mode-option-body">
                        <strong>{t("permissions.reviewTitle")}</strong>
                        <span>{t("permissions.reviewDesc")}</span>
                      </span>
                      {executionMode === "review" && <span className="mode-option-check" aria-hidden="true">✓</span>}
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={executionMode === "assisted"}
                      className={`mode-option ${executionMode === "assisted" ? "is-selected" : ""}`}
                      onClick={() => {
                        setModeMenuOpen(false);
                        onRequestExecutionMode("assisted");
                      }}
                    >
                      <span className="mode-option-icon" aria-hidden="true">⚖️</span>
                      <span className="mode-option-body">
                        <strong>
                          {t("permissions.assistedTitle")}{" "}
                          <span className="mode-option-tag">{t("permissions.assistedBadge")}</span>
                        </strong>
                        <span>{t("permissions.assistedDesc")}</span>
                      </span>
                      {executionMode === "assisted" && <span className="mode-option-check" aria-hidden="true">✓</span>}
                    </button>
                    <button
                      type="button"
                      role="menuitemradio"
                      aria-checked={executionMode === "turbo"}
                      className={`mode-option ${executionMode === "turbo" ? "is-selected" : ""}`}
                      onClick={() => {
                        setModeMenuOpen(false);
                        onRequestExecutionMode("turbo");
                      }}
                    >
                      <span className="mode-option-icon" aria-hidden="true">⚡</span>
                      <span className="mode-option-body">
                        <strong>
                          {t("permissions.turboTitle")}{" "}
                          <span className="mode-option-tag">{t("permissions.turboFromSettings")}</span>
                        </strong>
                        <span>{t("permissions.turboDesc")}</span>
                      </span>
                      {executionMode === "turbo" && <span className="mode-option-check" aria-hidden="true">✓</span>}
                    </button>
                    <div className="mode-popover-foot">
                      <span aria-hidden="true">ⓘ</span>
                      <span>{t("permissions.safetyNote")}</span>
                    </div>
                  </div>
                )}
                <button
                  type="button"
                  className={`mode-pill mode-notch ${executionMode === "turbo" ? "is-turbo" : executionMode === "assisted" ? "is-assisted" : ""}`}
                  data-testid="molchat-mode-trigger"
                  aria-haspopup="menu"
                  aria-expanded={modeMenuOpen}
                  title={t("permissions.title")}
                  onClick={() => setModeMenuOpen((open) => !open)}
                >
                  <span aria-hidden="true">
                    {executionMode === "turbo" ? "⚡" : executionMode === "assisted" ? "⚖️" : "🔒"}
                  </span>
                  <span className="mode-notch-label">
                    {executionMode === "turbo"
                      ? t("permissions.turboTitle")
                      : executionMode === "assisted"
                        ? t("permissions.assistedTitle")
                        : t("permissions.reviewTitle")}
                  </span>
                  <span className="mode-pill-caret" aria-hidden="true">⌄</span>
                </button>
              </div>
            </div>
          )}
          <div className="chat-input-row">
            {showVoiceButton && (
              <VoiceButton
                token={token}
                lang={lang}
                conversationId={activeIdRef.current}
                t={t}
                disabled={streaming}
                permissionGranted={micPermissionGranted}
                onRequestPermission={() => {
                  setVoicePermError(false);
                  setVoicePermOpen(true);
                }}
                resetSignal={voiceReset}
                startSignal={voiceStartSignal}
                onRecordingStart={() => {
                  setError(null);
                  voicePrefixRef.current = input.trimEnd();
                  setDictating(true);
                }}
                onPartialTranscript={(liveText) => {
                  const prefix = voicePrefixRef.current ?? "";
                  const trimmed = liveText.trim();
                  const next = prefix && trimmed ? `${prefix} ${trimmed}` : trimmed || prefix;
                  setInput(next);
                  requestAnimationFrame(() => fitBox());
                }}
                onTranscript={(text) => {
                  setError(null);
                  const trimmed = text.trim();
                  const prefix = voicePrefixRef.current;
                  voicePrefixRef.current = null;
                  setDictating(false);
                  setInput((prev) => {
                    if (prefix !== null) {
                      return prefix && trimmed ? `${prefix} ${trimmed}` : trimmed || prefix;
                  }
                  return prev.trim() ? `${prev.trimEnd()} ${trimmed}` : trimmed;
                });
                requestAnimationFrame(() => {
                  fitBox();
                  box.current?.focus();
                });
              }}
              onRecordingCancel={() => {
                voicePrefixRef.current = null;
                setDictating(false);
              }}
                onError={(message) => {
                  voicePrefixRef.current = null;
                  setDictating(false);
                  setLastText(null);
                  setError(message);
                }}
              />
            )}
            <label>
              <span className="visually-hidden">{t("chat.input")}</span>
              <textarea
                ref={box}
                rows={1}
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    if (!streaming && input.trim()) {
                      toBottom();
                      send(input);
                    }
                  }
                }}
                placeholder={t("chat.input")}
                disabled={streaming}
              />
            </label>
            <button
              type="submit"
              className="send-button"
              aria-label={t("chat.send")}
              title={t("chat.send")}
              disabled={streaming || !input.trim()}
            >
              <SendIcon />
              <span className="visually-hidden">{t("chat.send")}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
