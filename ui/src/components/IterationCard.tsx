import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, api, runWorkflow, type TimelineStep, type WorkflowProposal } from "../lib/api";
import { createCaseInHost } from "../lib/caseHost";
import { caseStatusInHost } from "../lib/caseStatusHost";
import { evaluateCaseInHost } from "../lib/evaluationHost";
import type { ExecutionMode } from "../lib/hostSession";
import type { StringKey } from "../lib/i18n";
import { auditPreparationInHost } from "../lib/preparationHost";
import { assignReceptorInHost } from "../lib/receptorHost";
import { loadSmilesInHost } from "../lib/smilesHost";
import { renderVideoInHost } from "../lib/molcyHost";
import { newNoticeId, notifyHost } from "../lib/hostNotify";
import { reportProgress, reportStatus, type BubbleStatus, type PlanProgress, type ProgressPhase, type ProgressStepState } from "../lib/hostStatus";
import { BookmarkIcon, StepDoneIcon, StepFailedIcon, StepPendingIcon, StepRunningIcon, StepSkippedIcon } from "./Icons";

type Phase = "pending" | "running" | "done" | "cancelled" | "interrupted";

interface Row {
  status: string;
  outcome: string | null;
  vina: number | null;
  physical: string | null;
  reason: string | null;
}

interface Summary {
  state: string;
  counts: Record<string, number> | null;
  selected: { name: string; task_id: string; vina_kcal_mol: number | null; physical_status: string | null } | null;
  saved: string | null;
  video: string | null;
  preparation: string | null;
  videoPending: boolean;
  videoProgress: string | null;
  files: Record<string, number>;
  paths: Record<string, string>;
  notes: string[];
}

const MARKS: Record<StepState, typeof StepDoneIcon> = { pending: StepPendingIcon, running: StepRunningIcon, done: StepDoneIcon,
  failed: StepFailedIcon, skipped: StepSkippedIcon };
const STEPS: TimelineStep[] = ["case", "receptor", "molecules", "moldex", "video", "preparation", "deliverable"];
type StepState = "pending" | "running" | "done" | "failed" | "skipped";
interface StepView { state: StepState; detail: string | null }

/** Keep only well-formed iterations: the card renders what the sidecar says, so it checks the shape first. */
export function validWorkflows(value: unknown): WorkflowProposal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): WorkflowProposal[] => {
    if (typeof item !== "object" || item === null) return [];
    const p = item as Record<string, unknown>;
    if (typeof p["id"] !== "string" || !/^[a-f0-9]{32}$/.test(p["id"])) return [];
    if (p["kind"] !== "iteration" || typeof p["digest"] !== "string" || !/^sha256:[a-f0-9]{64}$/.test(p["digest"])) return [];
    if (typeof p["title"] !== "string" || p["title"].length === 0 || p["title"].length > 120) return [];
    if (!Array.isArray(p["lines"]) || p["lines"].length > 16 || !p["lines"].every((l) => typeof l === "string" && l.length <= 500)) return [];
    if (!Array.isArray(p["molecules"]) || p["molecules"].length > 12 || !p["molecules"].every((m) => typeof m === "string" && m.length <= 80)) return [];
    const steps = Array.isArray(p["steps"]) ? (p["steps"] as unknown[]).filter((step): step is TimelineStep => typeof step === "string" && STEPS.includes(step as TimelineStep)) : undefined;
    const hasThreshold = typeof p["has_threshold"] === "boolean" ? p["has_threshold"] : undefined;
    return [{ id: p["id"], kind: "iteration", digest: p["digest"], title: p["title"], lines: p["lines"] as string[], molecules: p["molecules"] as string[],
      ...(steps ? { steps } : {}), ...(hasThreshold !== undefined ? { has_threshold: hasThreshold } : {}) }];
  }).slice(0, 1);
}

function progressText(value: unknown): string | null {
  if (typeof value !== "object" || value === null) return null;
  const done = (value as Record<string, unknown>)["fotogramas"], total = (value as Record<string, unknown>)["total"];
  return typeof done === "number" && typeof total === "number" && total > 0 ? `${Math.round((100 * done) / total)} %` : null;
}

const kcal = (value: number) => value.toFixed(1).replace("-", "−");

/** The bubble's line for a plan card. Exported for its tests. */
export function bubbleLine(phase: Phase, rows: Row[], timeline: Partial<Record<TimelineStep, StepView>>, summary: Summary | null,
  message: string | null, steps: TimelineStep[], t: (key: StringKey) => string): BubbleStatus | null {
  if (phase === "pending") return { state: "attention", text: t("bubble.approve") };
  if (phase === "cancelled") return null;
  if (phase === "interrupted") return { state: "error", text: t("bubble.interrupted") };
  if (phase === "running") {
    const running = rows.findIndex((row) => row.status === "running");
    const lastVina = [...rows].reverse().find((row) => row.vina !== null)?.vina ?? null;
    const previous = lastVina === null ? "" : ` · ${t("bubble.lastVina")} ${kcal(lastVina)}`;
    if (running >= 0) {
      return { state: "working", text: t("bubble.evaluating").replace("{n}", String(running + 1)).replace("{total}", String(rows.length)) + previous };
    }
    const step = steps.find((name) => timeline[name]?.state === "running");
    return { state: "working", text: step ? `${t(`iteration.timeline.${step}` as StringKey)}…${previous}` : message ?? t("bubble.working") };
  }
  if (summary?.videoPending) {
    return { state: "working", text: t("bubble.video") + (summary.videoProgress ? ` ${summary.videoProgress}` : "") };
  }
  if (summary?.selected) {
    const vina = summary.selected.vina_kcal_mol;
    return { state: "done", text: `${t("bubble.done")}: ${summary.selected.name}` + (vina === null ? "" : ` · Vina ${kcal(vina)}`) };
  }
  return { state: "done", text: t("bubble.noneQualified") };
}

const MOLECULE_STATE: Record<string, ProgressStepState> = { pending: "pending", running: "running", evaluated: "done",
  skipped: "skipped", failed: "failed", timeout: "failed", unknown: "failed" };

/** The plan for the host's autopilot view: nothing while it waits for approval or after it was cancelled (a person is
 * deciding, not MolChat). Exported for its tests. */
export function planProgress(phase: Phase, rows: Row[], timeline: Partial<Record<TimelineStep, StepView>>, summary: Summary | null,
  bubble: BubbleStatus | null, proposal: WorkflowProposal, steps: TimelineStep[], t: (key: StringKey) => string): PlanProgress | null {
  if (phase === "pending" || phase === "cancelled") return null;
  const stage: ProgressPhase = phase === "interrupted" ? "stopped" : phase === "running" ? "running"
    : summary?.videoPending ? "rendering" : "done";
  return {
    title: proposal.lines[0] ?? proposal.title,
    phase: stage,
    now: bubble?.text ?? t("bubble.working"),
    steps: steps.map((step) => ({ label: t(`iteration.timeline.${step}` as StringKey), state: timeline[step]?.state ?? "pending" })),
    molecules: proposal.molecules.map((name, index) => ({ name, state: MOLECULE_STATE[rows[index]?.status ?? "pending"] ?? "failed",
      vina: rows[index]?.vina ?? null, meets: rows[index]?.outcome === "qualifies" })),
  };
}

const blank = (): Row => ({ status: "pending", outcome: null, vina: null, physical: null, reason: null });
const text = (value: unknown): string | null => (typeof value === "string" ? value : null);
const num = (value: unknown): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function summaryOf(value: unknown): Summary | null {
  if (typeof value !== "object" || value === null) return null;
  const s = value as Record<string, unknown>;
  const selected = s["selected"] as Record<string, unknown> | null;
  return {
    state: text(s["state"]) ?? "unknown",
    counts: typeof s["counts"] === "object" ? (s["counts"] as Record<string, number> | null) : null,
    selected: selected && typeof selected === "object"
      ? { name: text(selected["name"]) ?? "", task_id: text(selected["task_id"]) ?? "", vina_kcal_mol: num(selected["vina_kcal_mol"]),
          physical_status: text(selected["physical_status"]) } : null,
    saved: text(s["saved"]), video: text(s["video"]), preparation: text(s["preparation"]), videoPending: s["video_pending"] === true,
    videoProgress: progressText(s["video_progress"]),
    files: typeof s["files"] === "object" && s["files"] ? (s["files"] as Record<string, number>) : {},
    paths: typeof s["paths"] === "object" && s["paths"] ? (s["paths"] as Record<string, string>) : {},
    notes: Array.isArray(s["notes"]) ? s["notes"].filter((n): n is string => typeof n === "string") : [],
  };
}

/**
 * The approval card of an iteration. The model only proposes; the person's click binds the plan's digest and runs it.
 * From then on this card is the window the plan uses to act on MolDesign (create the case, load a molecule, start a
 * run), so it relays those requests exactly as a chat turn does, and shows each molecule as it is evaluated.
 */
export default function IterationCard({
  proposal, token, t, onSessionInvalid, onSavePlan, executionMode = "review",
}: {
  proposal: WorkflowProposal;
  token: string;
  t: (key: StringKey) => string;
  onSessionInvalid: () => void;
  onSavePlan?: (proposal: WorkflowProposal) => void;
  executionMode?: ExecutionMode;
}) {
  const [savedAsPlan, setSavedAsPlan] = useState(false);
  const [downloadedFile, setDownloadedFile] = useState<string | null>(null);
  const [phase, setPhase] = useState<Phase>("pending");
  const [rows, setRows] = useState<Row[]>(() => proposal.molecules.map(blank));
  const [message, setMessage] = useState<string | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const autoTriggered = useRef(false);
  const [timeline, setTimeline] = useState<Partial<Record<TimelineStep, StepView>>>({});
  const mark = (step: TimelineStep, state: StepState, detail: string | null = null) =>
    setTimeline((prev) => ({ ...prev, [step]: { state, detail } }));
  const finished = useRef(false);

  useEffect(() => () => { stop.current?.(); }, []);

  const update = (index: number, patch: Partial<Row>) =>
    setRows((prev) => prev.map((row, i) => (i === index ? { ...row, ...patch } : row)));

  const fail = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) onSessionInvalid();
    else if (err instanceof ApiError && err.status === 404) setProblem(t("iteration.expired"));
    else if (err instanceof ApiError) setProblem(err.message);
    else setProblem(t("iteration.unreachable"));
    setPhase((current) => (current === "running" && !finished.current ? "interrupted" : "pending"));
  }, [onSessionInvalid, t]);

  const relay = useCallback((event: Record<string, unknown>) => {
    const id = event["request_id"];
    if (typeof id !== "string") return;
    if (event["type"] === "host_action_expired") {
      if (window.parent !== window) {
        window.parent.postMessage(
          { type: "molchat-host-message", kind: "cancel_pending_action", request_id: id },
          "*",
        );
      }
      return;
    }
    const name = event["case_name"];
    const report = (promise: Promise<unknown>) =>
      void promise.catch((err: unknown) => {
        if (err instanceof ApiError && err.status === 401) {
          onSessionInvalid();
          return;
        }
        if (err instanceof ApiError && err.status === 404) return;
        setProblem(t("iteration.unreachable"));
      });
    if (event["type"] === "case_create" && typeof event["name"] === "string") {
      report(createCaseInHost(id, event["name"]).then((r) => api.reportCaseResult(token, id, r)));
    } else if (event["type"] === "case_smiles" && typeof name === "string" && typeof event["smiles"] === "string") {
      report(loadSmilesInHost(id, name, event["smiles"]).then((r) => api.reportSmilesResult(token, id, r)));
    } else if (event["type"] === "case_receptor" && typeof name === "string" && typeof event["pdb_id"] === "string") {
      report(assignReceptorInHost(id, name, event["pdb_id"]).then((r) => api.reportReceptorResult(token, id, r)));
    } else if (event["type"] === "case_evaluation" && typeof name === "string") {
      report(evaluateCaseInHost(id, name).then((r) => api.reportEvaluationResult(token, id, r)));
    } else if (event["type"] === "case_molcy" && typeof event["task_id"] === "string" && typeof event["scene"] === "string"
        && typeof event["format"] === "string" && typeof event["presentation"] === "string") {
      report(renderVideoInHost(id, event["task_id"], event["scene"], event["format"], event["presentation"])
        .then((r) => api.reportMolcyResult(token, id, r)));
    } else if (event["type"] === "case_status" && typeof name === "string") {
      report(caseStatusInHost(id, name).then((r) => api.reportCaseStatusResult(token, id, r)));
    } else if (event["type"] === "case_preparation" && typeof name === "string" && typeof event["task_id"] === "string") {
      report(auditPreparationInHost(id, name, event["task_id"]).then((r) => api.reportPreparationResult(token, id, r)));
    }
  }, [onSessionInvalid, token, t]);

  const onEvent = useCallback((event: Record<string, unknown>) => {
    if (event["type"] !== "workflow") { relay(event); return; }
    const kind = event["event"];
    if (kind === "approved") mark("case", "running");
    if (kind === "case_step") {
      const ok = event["status"] === "created" || event["status"] === "exists" || event["status"] === "applied" || event["status"] === "already_selected";
      // «key» names the step whatever the language; older sidecars only sent the Spanish label
      const step: TimelineStep = event["key"] === "receptor" || event["step"] === "asignar el receptor" ? "receptor" : "case";
      mark(step, ok ? "done" : "failed", text(event["status"]));
      if (ok && step === "case") mark("receptor", "running");
      if (ok && step === "receptor") mark("molecules", "running");
    }
    // The loop is over once the plan moves on: the molecules step stops reading «running» (the banner named it while
    // Preparation was auditing). Its count comes with the final summary.
    if (kind === "saved" || kind === "video" || (kind === "phase" && event["phase"] === "preparation")) {
      setTimeline((prev) => (prev.molecules?.state === "running" ? { ...prev, molecules: { state: "done", detail: prev.molecules.detail } } : prev));
    }
    if (kind === "saved" && typeof event["result"] === "object" && event["result"]) {
      const status = text((event["result"] as Record<string, unknown>)["status"]);
      mark("moldex", status === "saved" || status === "already_saved" ? "done" : "failed", status);
    }
    if (kind === "video" && typeof event["result"] === "object" && event["result"]) {
      const status = text((event["result"] as Record<string, unknown>)["status"]);
      mark("video", status === "started" ? "running" : "failed", status === "started" ? null : status);
    }
    if (kind === "phase" && event["phase"] === "preparation") mark("preparation", "running");
    if (kind === "molecule_started" && typeof event["index"] === "number") {
      update(event["index"] - 1, { status: "running" });
    } else if (kind === "molecule" && typeof event["record"] === "object" && event["record"]) {
      const record = event["record"] as Record<string, unknown>;
      if (typeof record["index"] === "number") {
        update(record["index"] - 1, { status: text(record["status"]) ?? "unknown", outcome: text(record["outcome"]),
          vina: num(record["affinity_kcal"]), physical: text(record["physical_status"]), reason: text(record["reason"]) });
      }
    } else if (kind === "phase") {
      setMessage(text(event["message"]));
    } else if (kind === "done") {
      finished.current = true;
      const result = summaryOf(event["summary"]);
      setSummary(result);
      setMessage(null);
      if (result) settle(result);
      setPhase(result && (result.state === "interrupted" || result.state === "failed") ? "interrupted" : "done");
    }
  }, [relay]);

  // The plan ends before the render does: follow the summary until the background video is in the delivery.
  const [videoAdded, setVideoAdded] = useState(false);
  const pending = phase === "done" && summary?.videoPending === true;
  useEffect(() => {
    if (!pending) return;
    const timer = window.setInterval(() => {
      void api.getWorkflow(token, proposal.id).then((state) => {
        const next = summaryOf(state.summary);
        if (!next) return;
        setSummary(next);
        settle(next);
        if (!next.videoPending) {
          const added = next.files["entrega.zip"] !== undefined && next.video === "completo";
          setVideoAdded(added);
          if (added) notifyHost(newNoticeId(), "video_ready", t("iteration.file.entrega.zip"));
        }
      }).catch(() => {});
    }, 8000);
    return () => window.clearInterval(timer);
  }, [pending, token, proposal.id]);

  const settle = (result: Summary) => {
    setTimeline((prev) => {
      const next = { ...prev };
      const counts = result.counts ?? {};
      const evaluated = counts["evaluated"] ?? 0;
      next.molecules = { state: result.state === "blocked" ? "failed" : "done",
        detail: result.selected ? `${evaluated}/${proposal.molecules.length} · ${result.selected.name}` : `${evaluated}/${proposal.molecules.length}` };
      if (next.case?.state === "running") next.case = { state: "done", detail: null };
      if (next.receptor?.state === "running") next.receptor = { state: "done", detail: null };
      if (!result.selected) {
        for (const step of ["moldex", "video", "preparation"] as TimelineStep[]) next[step] = { state: "skipped", detail: null };
      } else {
        if (result.saved) next.moldex = { state: result.saved === "saved" || result.saved === "already_saved" ? "done" : "failed", detail: result.saved };
        if (result.videoPending) next.video = { state: "running", detail: result.videoProgress };
        else if (result.video) next.video = { state: result.video === "completo" ? "done" : "failed", detail: result.video };
        if (result.preparation) next.preparation = { state: ["failed", "audit_failed", "export_failed", "unavailable", "not_run", "unknown", "case_mismatch", "case_not_found"].includes(result.preparation) ? "failed" : "done", detail: result.preparation };
      }
      if (result.files["entrega.zip"] !== undefined) next.deliverable = { state: result.videoPending ? "running" : "done", detail: result.videoPending ? t("iteration.timeline.waitingVideo") : null };
      return next;
    });
  };

  const approve = () => {
    setProblem(null);
    setPhase("running");
    finished.current = false;
    stop.current = runWorkflow(token, proposal.id, proposal.digest, onEvent, fail);
  };

  // In Turbo mode, iteration plans auto-approve once on mount so nothing stalls waiting for a manual click.
  useEffect(() => {
    if (executionMode === "turbo" && phase === "pending" && !autoTriggered.current) {
      autoTriggered.current = true;
      approve();
    }
  }, [executionMode, phase]);

  const cancel = async () => {
    setProblem(null);
    try {
      const result = await api.cancelWorkflow(token, proposal.id);
      if (result.state === "cancelled") setPhase("cancelled");
    } catch (err) { fail(err); }
  };

  const download = async (name: string) => {
    // Saved under the plan's language («delivery.zip»), as the sidecar writes it on disk; it is served by its own name.
    const saveAs = t(`iteration.file.${name}` as StringKey);
    const notice = newNoticeId();
    notifyHost(notice, "started", saveAs);
    try {
      const blob = await api.workflowFile(token, proposal.id, name);
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = saveAs;
      anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      notifyHost(notice, "done", saveAs);
      setDownloadedFile(name);
      window.setTimeout(() => setDownloadedFile((cur) => (cur === name ? null : cur)), 5000);
    } catch { notifyHost(notice, "failed", saveAs); setProblem(t("iteration.downloadFailed")); }
  };

  // One line for the host's bubble: what the plan is doing now, so it can be followed with the panel minimised.
  useEffect(() => {
    const line = bubbleLine(phase, rows, timeline, summary, message, proposal.steps ?? STEPS, t);
    reportStatus(`iteration:${proposal.id}`, line);
    reportProgress(`iteration:${proposal.id}`, planProgress(phase, rows, timeline, summary, line, proposal, proposal.steps ?? STEPS, t));
  }, [phase, rows, timeline, summary, message, proposal, t]);
  useEffect(() => () => { reportStatus(`iteration:${proposal.id}`, null); reportProgress(`iteration:${proposal.id}`, null); }, [proposal.id]);

  const hasThreshold = proposal.has_threshold !== false;
  const label = (row: Row) => {
    if (row.outcome) {
      if (!hasThreshold && row.outcome === "qualifies") return t("iteration.reading.validNoThreshold");
      if (!hasThreshold && row.outcome === "near") return t("iteration.reading.nearNoThreshold");
      return t(`iteration.reading.${row.outcome}` as StringKey);
    }
    return t(`iteration.state.${row.status}` as StringKey);
  };
  const files = summary ? Object.keys(summary.files) : [];
  return (
    <div className="action-card iteration-card" role="group" aria-label={t("iteration.group")} data-phase={phase}>
      <p className="action-title"><strong>{proposal.title}</strong></p>
      {phase === "pending" && <ul>{proposal.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>}
      {phase !== "pending" && phase !== "cancelled" && (
        <ol className="iteration-timeline" aria-label={t("iteration.timeline")}>
          {(proposal.steps ?? STEPS).map((step) => {
            const view = timeline[step] ?? { state: "pending" as StepState, detail: null };
            return (
              <li key={step} data-state={view.state}>
                <span className="timeline-mark" aria-hidden="true">{(() => { const Mark = MARKS[view.state]; return <Mark />; })()}</span>
                <span>{t(`iteration.timeline.${step}` as StringKey)}</span>
                {view.detail && <span className="muted"> · {view.detail}</span>}
                <span className="visually-hidden"> ({t(`iteration.timeline.state.${view.state}` as StringKey)})</span>
              </li>
            );
          })}
        </ol>
      )}
      {phase !== "pending" && phase !== "cancelled" && (
        <table className="iteration-table">
          <thead><tr><th>{t("iteration.colMolecule")}</th><th>{t("iteration.colState")}</th><th>{t("iteration.colVina")}</th><th>{t("iteration.colControls")}</th></tr></thead>
          <tbody>
            {proposal.molecules.map((name, index) => {
              const row = rows[index];
              const showInlineReason =
                Boolean(row.reason)
                && (row.status === "failed" || row.status === "timeout" || row.status === "unknown");
              return (
                <>
                  <tr key={`${index}-main`} data-outcome={row.outcome ?? row.status} title={row.reason ?? undefined}>
                    <td>{name}</td><td>{label(row)}</td>
                    <td>{row.vina === null ? "—" : row.vina}</td><td>{row.physical ?? "—"}</td>
                  </tr>
                  {showInlineReason && (
                    <tr key={`${index}-reason`} className="iteration-reason-row" data-testid="iteration-row-reason">
                      <td colSpan={4}>{row.reason}</td>
                    </tr>
                  )}
                </>
              );
            })}
          </tbody>
        </table>
      )}
      {phase === "pending" && (
        <>
          <p className="muted">{executionMode === "assisted" ? t("iteration.pendingAssisted") : t("iteration.pending")}</p>
          <div className="action-buttons">
            <button type="button" className="btn-primary" onClick={approve}>{t("iteration.approve")}</button>
            <button type="button" className="btn-ghost" onClick={() => void cancel()}>{t("iteration.cancel")}</button>
            {onSavePlan && (
              <button
                type="button"
                className="btn-accent-soft btn-sm btn-inline"
                disabled={savedAsPlan}
                onClick={() => { onSavePlan(proposal); setSavedAsPlan(true); }}
              >
                <BookmarkIcon />
                <span>{t(savedAsPlan ? "plans.savedFromChat" : "plans.saveFromChat")}</span>
              </button>
            )}
          </div>
        </>
      )}
      {phase === "running" && (
        <p role="status" className="muted">
          {message ?? (executionMode === "turbo" ? t("iteration.autoRunning") : t("iteration.running"))}
        </p>
      )}
      {phase === "cancelled" && <p className="muted">{t("iteration.cancelled")}</p>}
      {phase === "interrupted" && <p role="alert" className="error">{t("iteration.interrupted")}</p>}
      {summary && (phase === "done" || phase === "interrupted") && (
        <div className="iteration-summary" role="status">
          <p><strong>{t("iteration.done")}</strong></p>
          {summary.selected ? (
            <ul>
              <li>{hasThreshold ? t("iteration.selected") : t("iteration.bestVina")}: {summary.selected.name} · Vina {summary.selected.vina_kcal_mol ?? "—"} kcal/mol · {summary.selected.physical_status ?? "—"}</li>
              {summary.saved && <li>{t("iteration.saved")}: {summary.saved}</li>}
              {summary.video && <li>{t("iteration.video")}: {summary.video}</li>}
              {summary.videoPending && <li role="status">{t("iteration.videoRendering")}</li>}
              {videoAdded && <li>{t("iteration.videoAdded")}</li>}
              {summary.preparation && <li>{t("iteration.preparation")}: {summary.preparation}</li>}
            </ul>
          ) : summary.state !== "interrupted" && summary.state !== "failed" ? (
            <p>{hasThreshold ? t("iteration.noneQualified") : t("iteration.nonePassedNoThreshold")}</p>
          ) : null}
          {summary.notes.length > 0 && (
            <ul>
              {summary.notes.map((note, index) => (
                <li
                  key={index}
                  className={/^(Aviso crítico|Critical warning)\b/.test(note) ? "iteration-critical-note" : "muted"}
                >
                  {note}
                </li>
              ))}
            </ul>
          )}
          <div className="action-buttons">
            {files.includes("cuaderno.pdf") && (
              <button type="button" className="btn-primary btn-sm" onClick={() => void download("cuaderno.pdf")}>
                {downloadedFile === "cuaderno.pdf" ? `✓ ${t("iteration.downloadedHint")}` : t("iteration.notebook")}
              </button>
            )}
            {files.includes("cuaderno.md") && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => void download("cuaderno.md")}>
                {downloadedFile === "cuaderno.md" ? `✓ ${t("iteration.downloadedHint")}` : t("iteration.notebookMd")}
              </button>
            )}
            {files.includes("entrega.zip") && <button type="button" className="btn-ghost btn-sm" onClick={() => void download("entrega.zip")}>
              {downloadedFile === "entrega.zip" ? `✓ ${t("iteration.downloadedHint")}` : t(summary.videoPending ? "iteration.deliverableNow" : "iteration.deliverable")}</button>}
            {onSavePlan && (
              <button
                type="button"
                className="btn-accent-soft btn-sm btn-inline"
                disabled={savedAsPlan}
                onClick={() => { onSavePlan(proposal); setSavedAsPlan(true); }}
              >
                <BookmarkIcon />
                <span>{t(savedAsPlan ? "plans.savedFromChat" : "plans.saveFromChat")}</span>
              </button>
            )}
          </div>
          {summary.videoPending && files.includes("entrega.zip") && <p className="muted" role="note">{t("iteration.videoPendingWarn")}</p>}
          {summary.paths["entrega.zip"] && <p className="muted">{t("iteration.savedAt")}: {summary.paths["entrega.zip"]}</p>}
        </div>
      )}
      {problem && <p role="alert" className="error">{problem}</p>}
    </div>
  );
}
