import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ApiError,
  api,
  openEventStream,
  type ConversationSummary,
  type HarnessJob,
} from "../lib/api";
import { linksForReport, postToHost } from "../lib/deeplinks";
import type { StringKey } from "../lib/i18n";
import { ChevronIcon, ExternalIcon, TrashIcon } from "./Icons";

interface ExecutionView {
  id: string;
  digest: string;
  state: string;
  report: Record<string, unknown> | null;
}

type HistoryFilter = "all" | "chats" | "runs";
type HarnessStep = HarnessJob["steps"][number];

const TERMINAL = new Set([
  "completed",
  "failed",
  "blocked",
  "awaiting_approval",
  "ambiguous",
  "cancelled",
]);

const OK_STEP_STATUS = new Set(["ok", "created", "applied", "exists", "started", "match"]);
const BAD_STEP_STATUS = new Set([
  "failed",
  "error",
  "permission_denied",
  "invalid",
  "invalid_smiles",
  "unavailable",
  "not_found",
]);

const STEP_LABELS: Record<string, StringKey> = {
  ok: "jobs.stepOk",
  created: "jobs.stepCreated",
  applied: "jobs.stepApplied",
  exists: "jobs.stepExists",
  started: "jobs.stepEvaluationStarted",
  started_unregistered: "jobs.stepEvaluationUnregistered",
  not_found: "jobs.stepNotFound",
  unavailable: "jobs.stepUnavailable",
  permission_denied: "jobs.stepDenied",
  invalid: "jobs.stepInvalid",
  invalid_smiles: "jobs.stepInvalid",
  ambiguous: "jobs.stepAmbiguous",
  busy: "jobs.stepBusy",
  failed: "jobs.stepFailed",
  error: "jobs.stepFailed",
  unknown: "jobs.stepUnknown",
  running: "jobs.stepRunning",
  match: "jobs.structureMatch",
  match_stereo_unspecified: "jobs.structureUnspecified",
  different_stereochemistry: "jobs.structureStereoDiffers",
  different_structure: "jobs.structureDiffers",
  changed: "jobs.structureChanged",
  unverifiable: "jobs.structureUnverifiable",
  no_reference: "jobs.noReference",
  not_ready: "jobs.editorNotReady",
  too_large: "jobs.editorTooLarge",
  read_limit: "jobs.editorReadLimit",
};

const TOOL_LABELS: Record<string, StringKey> = {
  create_case: "history.tool.create_case",
  search_receptors: "history.tool.search_receptors",
  pubchem_lookup: "history.tool.pubchem_lookup",
  load_case_smiles: "history.tool.load_case_smiles",
  assign_case_receptor: "history.tool.assign_case_receptor",
  evaluate_case: "history.tool.evaluate_case",
  compute_properties: "history.tool.compute_properties",
  evaluation_status: "history.tool.evaluation_status",
  list_cases: "history.tool.list_cases",
  list_evaluations: "history.tool.list_evaluations",
  get_run_receipt: "history.tool.get_run_receipt",
  inspect_interactions: "history.tool.inspect_interactions",
  check_receptor_readiness: "history.tool.check_receptor_readiness",
  inspect_sar: "history.tool.inspect_sar",
  validate_analog_candidates: "history.tool.validate_analog_candidates",
  list_anti_targets: "history.tool.list_anti_targets",
  propose_selectivity_panel: "history.tool.propose_selectivity_panel",
  propose_batch_screening: "history.tool.propose_batch_screening",
  get_batch_status: "history.tool.get_batch_status",
  propose_dossier_export: "history.tool.propose_dossier_export",
  chembl_lookup: "history.tool.chembl_lookup",
  pdb_lookup: "history.tool.pdb_lookup",
  check_runtime_resources: "history.tool.check_runtime_resources",
  compare_poses: "history.tool.compare_poses",
  explain_evaluation: "history.tool.explain_evaluation",
  propose_iteration: "history.tool.propose_iteration",
  save_to_moldex: "history.tool.save_to_moldex",
  request_molcy_video: "history.tool.request_molcy_video",
};

type StepChunk =
  | { kind: "single"; step: HarnessStep; index: number }
  | { kind: "group"; tool: string; steps: { step: HarnessStep; index: number }[] };

/** Groups 3+ consecutive successful calls to the same tool (e.g. pubchem_lookup × 12). Errors never collapse. */
function groupSteps(steps: HarnessStep[]): StepChunk[] {
  const chunks: StepChunk[] = [];
  let i = 0;
  while (i < steps.length) {
    const start = steps[i];
    if (OK_STEP_STATUS.has(start.status)) {
      let j = i + 1;
      while (j < steps.length && steps[j].tool === start.tool && OK_STEP_STATUS.has(steps[j].status)) {
        j++;
      }
      if (j - i >= 3) {
        chunks.push({
          kind: "group",
          tool: start.tool,
          steps: steps.slice(i, j).map((s, offset) => ({ step: s, index: i + offset + 1 })),
        });
        i = j;
        continue;
      }
    }
    chunks.push({ kind: "single", step: start, index: i + 1 });
    i++;
  }
  return chunks;
}

function cleanDetail(detail?: string): string {
  if (!detail) return "";
  return detail.replace(/^(?:name|query|case|pdb_id):\s*/i, "").trim();
}

function inferJobTitle(job: HarnessJob, fallback: string): string {
  const caseStep = job.steps.find((s) => s.tool === "create_case" && s.detail);
  if (caseStep?.detail) return cleanDetail(caseStep.detail);
  return fallback;
}

function stateTone(state: string): string {
  if (state === "completed") return "pill-ok";
  if (state === "running" || state === "queued") return "pill-accent";
  if (state === "partial" || state === "awaiting_approval" || state === "ambiguous") return "pill-warn";
  if (state === "failed" || state === "interrupted" || state === "blocked" || state === "cancelled") {
    return "pill-danger";
  }
  return "";
}

function stepDotClass(status: string): string {
  if (OK_STEP_STATUS.has(status)) return "";
  if (status === "running") return "running";
  if (BAD_STEP_STATUS.has(status)) return "danger";
  return "warn";
}

function summarizeSteps(job: HarnessJob): string[] {
  const counts = new Map<string, number>();
  for (const step of job.steps) {
    counts.set(step.tool, (counts.get(step.tool) ?? 0) + 1);
  }
  const pills: string[] = [`${job.steps.length}`];
  const pubchem = counts.get("pubchem_lookup");
  if (pubchem) pills.push(`${pubchem} PubChem`);
  const rec = job.steps.find((s) => s.tool === "search_receptors" && s.detail);
  if (rec?.detail) pills.push(cleanDetail(rec.detail));
  return pills;
}

function StepTimeline({
  steps,
  t,
  expandedGroups,
  onToggleGroup,
  keyPrefix,
}: {
  steps: HarnessStep[];
  t: (key: StringKey) => string;
  expandedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  keyPrefix: string;
}) {
  const chunks = useMemo(() => groupSteps(steps), [steps]);
  return (
    <ol className="trace-list">
      {chunks.map((chunk, ci) => {
        if (chunk.kind === "single") {
          const { step } = chunk;
          const label = TOOL_LABELS[step.tool] ? t(TOOL_LABELS[step.tool]) : null;
          const statusText = STEP_LABELS[step.status] ? t(STEP_LABELS[step.status]) : step.status;
          return (
            <li key={step.id} className="trace-item">
              <span className={`trace-dot ${stepDotClass(step.status)}`} aria-hidden="true" />
              <div className="trace-row">
                <span>
                  {label ? (
                    <>
                      <strong>{label}</strong>
                      <span className="trace-tool-code">{step.tool}</span>
                    </>
                  ) : (
                    <strong>{step.tool}</strong>
                  )}
                </span>
                <span className="muted" style={{ fontSize: 11 }}>{statusText}</span>
              </div>
              {step.detail && <div className="trace-detail">{step.detail}</div>}
            </li>
          );
        }

        const gKey = `${keyPrefix}:${ci}`;
        const open = expandedGroups.has(gKey);
        const label = TOOL_LABELS[chunk.tool] ? t(TOOL_LABELS[chunk.tool]) : chunk.tool;
        const preview = chunk.steps
          .slice(0, 4)
          .map((item) => cleanDetail(item.step.detail) || `#${item.index}`);
        const remaining = chunk.steps.length - preview.length;

        return (
          <li key={gKey} className="trace-item">
            <span className="trace-dot" aria-hidden="true" />
            <div className="trace-group-card">
              <button
                type="button"
                className="trace-group-toggle"
                aria-expanded={open}
                onClick={() => onToggleGroup(gKey)}
              >
                <div className="trace-group-head">
                  <span>
                    <strong>{label}</strong>
                    <span className="trace-tool-code">{chunk.tool}</span>{" "}
                    <span className="pill pill-accent mono">× {chunk.steps.length}</span>
                  </span>
                  <span className="muted btn-inline" style={{ fontSize: 11 }}>
                    <span>{open ? t("history.hideSteps") : t("history.showSteps")}</span>
                    <span
                      style={{
                        display: "inline-flex",
                        transform: open ? "rotate(180deg)" : "none",
                      }}
                    >
                      <ChevronIcon />
                    </span>
                  </span>
                </div>
                {!open && (
                  <div className="chip-list">
                    {preview.map((name, idx) => (
                      <span key={idx} className="arg-chip">
                        {name}
                      </span>
                    ))}
                    {remaining > 0 && (
                      <span className="pill pill-accent mono">
                        +{remaining} {t("history.more")}
                      </span>
                    )}
                  </div>
                )}
              </button>
              {open && (
                <ul className="trace-group-items">
                  {chunk.steps.map(({ step, index }) => (
                    <li key={step.id}>
                      <span>
                        <span className="mono dim">{index}. </span>
                        {cleanDetail(step.detail) || step.tool}
                      </span>
                      <span className="muted" style={{ fontSize: 10.5 }}>
                        {STEP_LABELS[step.status] ? t(STEP_LABELS[step.status]) : step.status}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export default function Jobs({
  token,
  t,
  locale = "es",
  focusId,
  onOpenConversation,
  onSessionInvalid,
}: {
  token: string;
  t: (key: StringKey) => string;
  locale?: "es" | "en";
  focusId: string | null;
  onOpenConversation?: (conversationId: string) => void;
  onSessionInvalid: () => void;
}) {
  const dateLocale = locale === "en" ? "en-US" : "es-ES";
  const [ids, setIds] = useState<string[]>([]);
  const [views, setViews] = useState<Record<string, ExecutionView>>({});
  const [error, setError] = useState<string | null>(null);
  const [hostNote, setHostNote] = useState(false);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [harnessJobs, setHarnessJobs] = useState<HarnessJob[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<HistoryFilter>("all");
  const [expandedCards, setExpandedCards] = useState<Set<string>>(() => new Set());
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(() => new Set());
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [expandedOutcomes, setExpandedOutcomes] = useState<Set<string>>(() => new Set());
  const aborters = useRef<Record<string, () => void>>({});

  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = () => {
      const jobsPromise = api.listHarnessJobs(token);
      const convsPromise =
        typeof api.listConversations === "function"
          ? api.listConversations(token).catch(() => [] as ConversationSummary[])
          : Promise.resolve([] as ConversationSummary[]);
      void Promise.all([jobsPromise, convsPromise])
        .then(([jobs, convs]) => {
          if (!active) return;
          setHarnessJobs(jobs);
          setConversations(convs);
          setLoading(false);
          setExpandedCards((prev) => {
            if (prev.size > 0) return prev;
            const first = jobs[0]?.id;
            return first ? new Set([first]) : prev;
          });
          if (jobs.some((job) => job.state === "running")) {
            timer = setTimeout(load, 3000);
          }
        })
        .catch((err: unknown) => {
          if (!active) return;
          setLoading(false);
          if (err instanceof ApiError && err.status === 401) onSessionInvalid();
          else setError(t("jobs.loadError"));
        });
    };
    load();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [token, t, onSessionInvalid]);

  useEffect(() => {
    if (focusId) setIds((prev) => (prev.includes(focusId) ? prev : [focusId, ...prev]));
  }, [focusId]);

  useEffect(() => () => Object.values(aborters.current).forEach((stop) => stop()), []);

  const watch = useCallback(
    (id: string) => {
      aborters.current[id]?.();
      const stop = openEventStream(
        token,
        `/v1/executions/${id}/events`,
        (event) => {
          const view = event as unknown as ExecutionView;
          setViews((prev) => ({ ...prev, [id]: view }));
          if (TERMINAL.has(view.state)) {
            aborters.current[id]?.();
            delete aborters.current[id];
          }
        },
        (err) => {
          if (err instanceof ApiError && err.status === 401) onSessionInvalid();
          else setError(err.message || t("error.generic"));
        },
      );
      aborters.current[id] = stop;
    },
    [token, t, onSessionInvalid],
  );

  useEffect(() => {
    for (const id of ids) {
      if (!views[id] && !aborters.current[id]) {
        void api
          .getExecution(token, id)
          .then((view) => {
            setViews((prev) => ({ ...prev, [id]: view }));
            if (!TERMINAL.has(view.state)) watch(id);
          })
          .catch((err: unknown) => {
            if (err instanceof ApiError && err.status === 401) onSessionInvalid();
            else setError(t("error.generic"));
          });
      }
    }
  }, [ids, views, token, watch, t, onSessionInvalid]);

  const cancel = async (id: string) => {
    try {
      await api.cancelExecution(token, id);
      watch(id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionInvalid();
      else setError(err instanceof Error ? err.message : t("error.generic"));
    }
  };

  const removeConversation = async (convId: string) => {
    try {
      await api.deleteConversation(token, convId);
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      setHarnessJobs((prev) => prev.filter((j) => j.conversation_id !== convId));
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) onSessionInvalid();
      else setError(t("error.generic"));
    }
  };

  const toggleCard = (id: string) =>
    setExpandedCards((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const toggleGroup = (key: string) =>
    setExpandedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  // Group harness jobs by conversation_id so conversations show their attached trace
  const { jobsByConv, orphanJobs } = useMemo(() => {
    const convIds = new Set(conversations.map((c) => c.id));
    const byConv = new Map<string, HarnessJob[]>();
    const orphans: HarnessJob[] = [];
    for (const job of harnessJobs) {
      if (convIds.has(job.conversation_id)) {
        const list = byConv.get(job.conversation_id) ?? [];
        list.push(job);
        byConv.set(job.conversation_id, list);
      } else {
        orphans.push(job);
      }
    }
    return { jobsByConv: byConv, orphanJobs: orphans };
  }, [conversations, harnessJobs]);

  const stateLabel = (st: string) =>
    t(
      (
        {
          completed: "jobs.completed",
          partial: "jobs.partial",
          failed: "jobs.failed",
          interrupted: "jobs.interrupted",
          running: "jobs.running",
          cancelled: "jobs.cancelled",
        } as Record<string, StringKey>
      )[st] ?? "jobs.unknown",
    );

  const totalChats = conversations.filter((c) => c.message_count > 0).length;
  const totalRuns = harnessJobs.length + ids.length;
  const isEmpty = totalChats === 0 && totalRuns === 0;

  if (isEmpty && !error) {
    return (
      <section className="panel-view">
        <h2 className="visually-hidden">{t("nav.jobs")}</h2>
        <div className="card" style={{ textAlign: "center", padding: "26px 16px" }}>
          <p className="muted" style={{ margin: 0 }}>
            {t(loading ? "jobs.loading" : "jobs.empty")}
          </p>
        </div>
      </section>
    );
  }

  const showChats = filter !== "runs";
  const showRuns = filter !== "chats";

  return (
    <section className="panel-view" aria-label={t("nav.jobs")}>
      <h2 className="visually-hidden">{t("nav.jobs")}</h2>

      {/* Filter pills */}
      <div className="filter-row" role="group" aria-label={t("nav.jobs")}>
        <button
          type="button"
          className={`filter-pill ${filter === "all" ? "active" : ""}`}
          onClick={() => setFilter("all")}
        >
          {t("history.all")} ({totalChats + orphanJobs.length + ids.length})
        </button>
        <button
          type="button"
          className={`filter-pill ${filter === "chats" ? "active" : ""}`}
          onClick={() => setFilter("chats")}
        >
          {t("history.chats")} ({totalChats})
        </button>
        <button
          type="button"
          className={`filter-pill ${filter === "runs" ? "active" : ""}`}
          onClick={() => setFilter("runs")}
        >
          {t("history.runs")} ({totalRuns})
        </button>
      </div>

      {error && (
        <p role="alert" className="error" style={{ margin: 0 }}>
          {error}
        </p>
      )}
      {hostNote && (
        <p className="muted" style={{ margin: 0 }}>
          {t("jobs.unhosted")}
        </p>
      )}

      {/* Unified Conversation cards (with attached tool traces when in "all"; pure chats in "chats") */}
      {showChats &&
        conversations.map((conv) => {
          const linked = jobsByConv.get(conv.id) ?? [];
          if (conv.message_count === 0 && linked.length === 0) return null;
          if (filter === "chats" && conv.message_count === 0) return null;
          const primaryJob = showRuns ? linked[0] : undefined;
          const totalLinkedSteps = linked.reduce((sum, item) => sum + item.steps.length, 0);
          const title =
            conv.summary ||
            (primaryJob ? inferJobTitle(primaryJob, conv.id.slice(0, 8)) : conv.id.slice(0, 8));
          const traceOpen = primaryJob ? expandedCards.has(primaryJob.id) : false;

          return (
            <article key={conv.id} className="job-card">
              <div className="job-card-head">
                <div className="job-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="job-title">{title}</h3>
                    <div className="job-meta">
                      <span>
                        {conv.message_count} {t("history.messages")}
                      </span>
                      {primaryJob && (
                        <>
                          <span>·</span>
                          <span>{t("jobs.agentFlow")}</span>
                        </>
                      )}
                      {conv.updated_at > 0 && (
                        <>
                          <span>·</span>
                          <span className="mono">
                            {new Date(conv.updated_at * 1000).toLocaleString(dateLocale)}
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  {primaryJob && (
                    <span className={`pill ${stateTone(primaryJob.state)}`}>
                      {stateLabel(primaryJob.state)}
                    </span>
                  )}
                </div>

                <div className="job-actions">
                  {primaryJob ? (
                    <button
                      type="button"
                      className="btn-sm btn-ghost btn-inline"
                      aria-expanded={traceOpen}
                      onClick={() => toggleCard(primaryJob.id)}
                    >
                      <span className="mono" style={{ color: "var(--accent)" }}>
                        {totalLinkedSteps} {totalLinkedSteps === 1 ? t("history.step") : t("history.steps")}
                      </span>
                      <span
                        style={{
                          display: "inline-flex",
                          transform: traceOpen ? "rotate(180deg)" : "none",
                        }}
                      >
                        <ChevronIcon />
                      </span>
                    </button>
                  ) : (
                    <span />
                  )}

                  <div style={{ display: "inline-flex", gap: 6 }}>
                    {onOpenConversation && conv.message_count > 0 && (
                      <button
                        type="button"
                        className="btn-sm btn-accent-soft"
                        onClick={() => onOpenConversation(conv.id)}
                      >
                        {t("history.open")}
                      </button>
                    )}
                    {confirmDeleteId === conv.id ? (
                      <span style={{ display: "inline-flex", gap: 4, alignItems: "center" }} role="group" aria-label={t("history.confirmDelete")}>
                        <button
                          type="button"
                          className="btn-sm btn-danger"
                          onClick={() => {
                            setConfirmDeleteId(null);
                            void removeConversation(conv.id);
                          }}
                        >
                          {t("history.delete")}
                        </button>
                        <button
                          type="button"
                          className="btn-sm btn-ghost"
                          onClick={() => setConfirmDeleteId(null)}
                        >
                          {t("history.cancelDelete")}
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn-sm btn-ghost"
                        aria-label={`${t("history.delete")} ${title}`}
                        title={t("history.delete")}
                        onClick={() => setConfirmDeleteId(conv.id)}
                      >
                        <TrashIcon />
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {primaryJob && traceOpen && (
                <div className="job-trace-body">
                  {linked.map((job) => (
                    <StepTimeline
                      key={job.id}
                      steps={job.steps}
                      t={t}
                      expandedGroups={expandedGroups}
                      onToggleGroup={toggleGroup}
                      keyPrefix={job.id}
                    />
                  ))}
                </div>
              )}
            </article>
          );
        })}

      {/* Standalone harness job executions (all harnessJobs in "runs"; only unlinked in "all") */}
      {showRuns &&
        (filter === "runs" ? harnessJobs : orphanJobs).map((job) => {
          const open = expandedCards.has(job.id);
          const inferred = inferJobTitle(job, t("jobs.agentFlow"));
          const pills = summarizeSteps(job);
          return (
            <article className="job-card" key={job.id}>
              <div className="job-card-head">
                <div className="job-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="job-title">{inferred}</h3>
                    <div className="job-meta">
                      {inferred !== t("jobs.agentFlow") && (
                        <>
                          <span>{t("jobs.agentFlow")}</span>
                          <span>·</span>
                        </>
                      )}
                      <span className="mono">
                        {new Date(job.created_at * 1000).toLocaleString(dateLocale)}
                      </span>
                    </div>
                  </div>
                  <span className={`pill ${stateTone(job.state)}`}>
                    {stateLabel(job.state)}
                  </span>
                </div>
                <div className="job-actions">
                  <div className="chip-list">
                    <span className="arg-chip">
                      {pills[0]} {pills[0] === "1" ? t("history.step") : t("history.steps")}
                    </span>
                    {pills.slice(1).map((p, i) => (
                      <span key={i} className="arg-chip">
                        {p}
                      </span>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="btn-sm btn-ghost btn-inline"
                    aria-expanded={open}
                    onClick={() => toggleCard(job.id)}
                  >
                    <span>{open ? t("history.hideSteps") : t("history.showSteps")}</span>
                    <span
                      style={{
                        display: "inline-flex",
                        transform: open ? "rotate(180deg)" : "none",
                      }}
                    >
                      <ChevronIcon />
                    </span>
                  </button>
                </div>
              </div>
              {open && (
                <div className="job-trace-body">
                  <StepTimeline
                    steps={job.steps}
                    t={t}
                    expandedGroups={expandedGroups}
                    onToggleGroup={toggleGroup}
                    keyPrefix={job.id}
                  />
                </div>
              )}
            </article>
          );
        })}

      {/* Plan executions submitted via Plans tab */}
      {showRuns &&
        ids.map((id) => {
          const view = views[id];
          if (!view) return null;
          const outcomes = Array.isArray(view.report?.["outcomes"])
            ? (view.report?.["outcomes"] as Record<string, unknown>[])
            : [];
          return (
            <article key={id} className="job-card">
              <div className="job-card-head">
                <div className="job-card-top">
                  <div style={{ minWidth: 0 }}>
                    <h3 className="job-title mono">{id}</h3>
                    <div className="job-meta">
                      <span className="digest">{view.digest}</span>
                    </div>
                  </div>
                  <span className={`pill ${stateTone(view.state)}`}>{stateLabel(view.state)}</span>
                </div>
                {!TERMINAL.has(view.state) && (
                  <div className="action-buttons" style={{ marginTop: 0 }}>
                    <button
                      type="button"
                      className="btn-danger btn-sm"
                      onClick={() => void cancel(id)}
                    >
                      {t("jobs.cancel")}
                    </button>
                  </div>
                )}
              </div>
              {outcomes.length > 0 && (
                <div className="job-trace-body">
                  <div className="card-kicker" style={{ marginBottom: 2 }}>
                    {t("jobs.report")}
                  </div>
                  <ol className="trace-list">
                    {outcomes.map((outcome, index) => {
                      const outKey = `${id}:${index}`;
                      const outOpen = expandedOutcomes.has(outKey);
                      const hasOutput = outcome["output"] !== undefined || outcome["result"] !== undefined;
                      const outData = outcome["output"] ?? outcome["result"];
                      return (
                      <li key={index} className="trace-item">
                        <span
                          className={`trace-dot ${outcome["error"] ? "danger" : ""}`}
                          aria-hidden="true"
                        />
                        <div className="trace-row">
                          <span>
                            <strong>{String(outcome["id"])}</strong>{" "}
                            <span className="trace-tool-code">{String(outcome["capability"])}</span>{" "}
                            <span className="muted" style={{ fontSize: 11 }}>
                              · {stateLabel(String(outcome["state"] ?? ""))}
                            </span>
                          </span>
                          {hasOutput && (
                            <button
                              type="button"
                              className="btn-sm btn-ghost"
                              aria-expanded={outOpen}
                              onClick={() =>
                                setExpandedOutcomes((prev) => {
                                  const next = new Set(prev);
                                  if (next.has(outKey)) next.delete(outKey);
                                  else next.add(outKey);
                                  return next;
                                })
                              }
                            >
                              {outOpen ? t("jobs.hideOutput") : t("jobs.showOutput")}
                            </button>
                          )}
                        </div>
                        {typeof outcome["error"] === "string" && outcome["error"] && (
                          <div className="error" style={{ fontSize: 11.5 }}>
                            {outcome["error"]}
                          </div>
                        )}
                        {typeof outcome["result_sha256"] === "string" && (
                          <div className="muted digest" style={{ marginTop: 2 }}>
                            {outcome["result_sha256"]}
                          </div>
                        )}
                        {outOpen && hasOutput && (
                          <pre className="muted" style={{ fontSize: 11, overflowX: "auto", maxHeight: 180, margin: "4px 0 0" }}>
                            {typeof outData === "string" ? outData.slice(0, 2000) : JSON.stringify(outData, null, 2).slice(0, 2000)}
                          </pre>
                        )}
                      </li>
                      );
                    })}
                  </ol>
                  <div className="action-buttons" style={{ marginTop: 2 }}>
                    {linksForReport(view.report).map((link, index) => (
                      <button
                        key={index}
                        type="button"
                        className="btn-sm btn-ghost btn-inline"
                        onClick={() => {
                          if (!postToHost(link)) setHostNote(true);
                        }}
                      >
                        <span>{link.kind}</span>
                        <ExternalIcon />
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </article>
          );
        })}
    </section>
  );
}
