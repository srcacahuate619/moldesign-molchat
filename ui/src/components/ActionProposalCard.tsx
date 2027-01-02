import { useEffect, useRef, useState } from "react";
import { ApiError, api, type ActionOutcome, type ActionProposal } from "../lib/api";
import { openBatchInHost, runBatchCohortInHost } from "../lib/batchHost";
import type { ExecutionMode } from "../lib/hostSession";
import { postToHost } from "../lib/deeplinks";
import { newNoticeId, notifyHost } from "../lib/hostNotify";
import type { StringKey } from "../lib/i18n";
import { reportStatus } from "../lib/hostStatus";

type Phase = "pending" | "running" | "done" | "cancelled";

const KINDS = [
  "save_moldex",
  "molcy_video",
  "molcy_photos",
  "selectivity_panel",
  "batch_screening",
  "export_dossier",
  "target_variant",
  "import_external_receptor",
];

// Lightweight single-case proposals auto-confirmed in Assisted mode.
// Heavy jobs (batch, selectivity, Molcy, variants) and external downloads still show Confirm/Cancel.
const ASSISTED_AUTO_KINDS = new Set<string>([
  "save_moldex",
  "export_dossier",
]);

// Explicit allowlist of non-destructive proposal kinds eligible for Turbo auto-confirm (DEC-03).
// Any future destructive kind stays outside this set and still requires manual confirmation.
const TURBO_AUTO_KINDS = new Set<string>([
  "save_moldex",
  "molcy_video",
  "molcy_photos",
  "selectivity_panel",
  "batch_screening",
  "export_dossier",
  "target_variant",
  "import_external_receptor",
]);

function shouldAutoConfirm(kind: string, executionMode: ExecutionMode): boolean {
  if (executionMode === "turbo") return TURBO_AUTO_KINDS.has(kind);
  if (executionMode === "assisted") return ASSISTED_AUTO_KINDS.has(kind);
  return false;
}

/** Keep only well-formed proposals: the card renders what the sidecar says, so it checks the shape first. */
export function validProposals(value: unknown): ActionProposal[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ActionProposal[] => {
    if (typeof item !== "object" || item === null) return [];
    const p = item as Record<string, unknown>;
    if (typeof p["id"] !== "string" || p["id"].length === 0 || p["id"].length > 64) return [];
    if (typeof p["kind"] !== "string" || !KINDS.includes(p["kind"])) return [];
    if (typeof p["title"] !== "string" || p["title"].length === 0 || p["title"].length > 120) return [];
    if (!Array.isArray(p["lines"]) || p["lines"].length > 12 || !p["lines"].every((line) => typeof line === "string" && line.length <= 400)) return [];
    return [{ id: p["id"], kind: p["kind"] as ActionProposal["kind"], title: p["title"], lines: p["lines"] as string[] }];
  }).slice(0, 2);
}

/**
 * A confirmation card. The model only proposes: nothing happens until the person presses Confirm, and the
 * sidecar (not this card) is what calls MolDesign. A lost answer is not a failure: pressing again returns
 * what happened instead of repeating it.
 */
export default function ActionProposalCard({
  proposal, token, t, onSessionInvalid, executionMode = "review",
}: {
  proposal: ActionProposal;
  token: string;
  t: (key: StringKey) => string;
  onSessionInvalid: () => void;
  executionMode?: ExecutionMode;
}) {
  const [phase, setPhase] = useState<Phase>("pending");
  const [outcome, setOutcome] = useState<ActionOutcome | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const autoTriggered = useRef(false);

  // The host's bubble says when an action waits for the person, so a minimised panel does not hide it.
  useEffect(() => {
    const source = `action:${proposal.id}`;
    reportStatus(source, phase === "pending" ? { state: "attention", text: t("bubble.confirm") }
      : phase === "running" ? { state: "working", text: proposal.title } : null);
  }, [phase, proposal.id, proposal.title, t]);
  useEffect(() => () => reportStatus(`action:${proposal.id}`, null), [proposal.id]);

  const settle = (state: "done" | "cancelled", result: ActionOutcome | null) => {
    setOutcome(result);
    setPhase(state);
  };

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) onSessionInvalid();
    else if (err instanceof ApiError && err.status === 404) setProblem(t("action.expired"));
    else if (err instanceof ApiError && err.status === 409) setProblem(t("action.busy"));
    else setProblem(t("action.unreachable"));
    setPhase("pending");
  };

  const run = async (decision: "confirm" | "cancel") => {
    setProblem(null);
    setPhase("running");
    try {
      const isHosted = typeof window !== "undefined" && window.parent !== window;
      if (
        decision === "confirm"
        && proposal.kind === "batch_screening"
        && isHosted
        && typeof api.prepareHostAction === "function"
        && typeof api.completeHostAction === "function"
      ) {
        const prep = await api.prepareHostAction(token, proposal.id);
        if (prep.state === "running" && prep.spec) {
          const hostResult = await runBatchCohortInHost(
            prep.spec.target_pdb_id,
            prep.spec.molecules,
            proposal.title,
          );
          if (hostResult.status === "unsupported") {
            await api.completeHostAction(token, proposal.id, { status: "unsupported" });
            const fallback = await api.confirmAction(token, proposal.id);
            const fallbackState: "done" | "cancelled" = fallback.state === "cancelled" ? "cancelled" : "done";
            settle(fallbackState, fallback.outcome);
            return;
          }
          const completed = await api.completeHostAction(token, proposal.id, hostResult);
          const completedState: "done" | "cancelled" = completed.state === "cancelled" ? "cancelled" : "done";
          settle(completedState, completed.outcome);
          return;
        }
        const prepState: "done" | "cancelled" = prep.state === "cancelled" ? "cancelled" : "done";
        settle(prepState, prep.outcome ?? null);
        return;
      }
      const resolution = decision === "confirm"
        ? await api.confirmAction(token, proposal.id)
        : await api.cancelAction(token, proposal.id);
      const nextState: "done" | "cancelled" = resolution.state === "cancelled" ? "cancelled" : "done";
      settle(nextState, resolution.outcome);
    } catch (err) {
      fail(err);
    }
  };

  const autoConfirmEligible = shouldAutoConfirm(proposal.kind, executionMode);

  // DEC-03: auto-confirm proposals eligible for the active host-authorized execution mode once.
  // Backend hard gates (MOLDESIGN_OFFLINE=1, red.py, 409 SITIO_NO_DETECTADO) still run on every execution.
  useEffect(() => {
    if (
      autoConfirmEligible
      && phase === "pending"
      && !autoTriggered.current
    ) {
      autoTriggered.current = true;
      void run("confirm");
    }
  }, [autoConfirmEligible, phase]);

  const done = outcome !== null && ["started", "saved", "completed", "exported", "created", "imported"].includes(outcome.status);
  const jobId = outcome?.status === "started" && typeof outcome.job_id === "string" ? outcome.job_id : null;
  const batchId =
    proposal.kind === "batch_screening" && outcome?.status === "started" && typeof outcome.batch_id === "string"
      ? outcome.batch_id
      : null;
  const downloadFile =
    outcome?.status === "exported" && outcome.download_available && typeof outcome.filename === "string"
      ? outcome.filename
      : null;
  const downloadArtifact = async () => {
    if (!downloadFile) return;
    const safeName = downloadFile.replace(/[^A-Za-z0-9._ -]/g, "_").slice(0, 80) || "dossier.pdf";
    const notice = newNoticeId();
    notifyHost(notice, "started", safeName);
    try {
      const blob = await api.actionFile(token, proposal.id);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = safeName;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 10000);
      notifyHost(notice, "done", safeName);
    } catch {
      notifyHost(notice, "failed", safeName);
      setProblem(t("action.unreachable"));
    }
  };
  const groupLabel = phase === "done" || phase === "cancelled" ? proposal.title : t("action.group");
  return (
    <div className="action-card" role="group" aria-label={groupLabel} data-phase={phase}>
      <p className="action-title"><strong>{proposal.title}</strong></p>
      <ul>{proposal.lines.map((line, index) => <li key={index}>{line}</li>)}</ul>
      {phase === "pending" || phase === "running" ? (
        <>
          <p className="muted">
            {phase === "running" && autoConfirmEligible ? t("action.autoRunning") : t("action.pending")}
          </p>
          <div className="action-buttons">
            <button type="button" disabled={phase === "running"} onClick={() => void run("confirm")}>
              {phase === "running" ? t("action.running") : t("action.confirm")}
            </button>
            <button type="button" disabled={phase === "running"} onClick={() => void run("cancel")}>{t("action.cancel")}</button>
          </div>
        </>
      ) : phase === "cancelled" ? (
        <p className="muted">{t("action.cancelled")}</p>
      ) : (
        <p role="status" className={done ? "action-result" : "action-result error"}>
          {outcome?.message ?? ""}
          {jobId && <> <button type="button" onClick={() => postToHost({ kind: "open_molcy", job_id: jobId })}>{t("action.openMolcy")}</button></>}
          {batchId && <> <button type="button" onClick={() => openBatchInHost(batchId)}>{t("action.openBatch")}</button></>}
          {downloadFile && (
            <>
              {" "}
              <button
                type="button"
                className="btn-accent-soft btn-sm btn-download-file"
                title={downloadFile}
                onClick={() => void downloadArtifact()}
              >
                {downloadFile}
              </button>
            </>
          )}
        </p>
      )}
      {problem && <p role="alert" className="error">{problem}</p>}
    </div>
  );
}
