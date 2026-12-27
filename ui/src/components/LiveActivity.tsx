import { useEffect, useState } from "react";
import type { ActivityStep } from "../lib/api";
import type { StringKey } from "../lib/i18n";

const TOOL_LABELS: Record<string, StringKey> = {
  pubchem_lookup: "history.tool.pubchem_lookup",
  create_case: "history.tool.create_case",
  compute_properties: "history.tool.compute_properties",
  load_case_smiles: "history.tool.load_case_smiles",
  search_receptors: "history.tool.search_receptors",
  assign_case_receptor: "history.tool.assign_case_receptor",
  evaluate_case: "history.tool.evaluate_case",
  get_evaluation_status: "history.tool.evaluation_status",
  evaluation_status: "history.tool.evaluation_status",
  list_cases: "history.tool.list_cases",
  list_evaluations: "history.tool.list_evaluations",
  get_run_receipt: "history.tool.get_run_receipt",
  inspect_interactions: "history.tool.inspect_interactions",
  check_receptor_readiness: "history.tool.check_receptor_readiness",
  audit_case_preparation: "history.tool.audit_case_preparation",
  inspect_sar: "history.tool.inspect_sar",
  validate_analog_candidates: "history.tool.validate_analog_candidates",
  list_anti_targets: "history.tool.list_anti_targets",
  propose_selectivity_panel: "history.tool.propose_selectivity_panel",
  propose_batch_screening: "history.tool.propose_batch_screening",
  get_batch_status: "history.tool.get_batch_status",
  propose_dossier_export: "history.tool.propose_dossier_export",
  check_runtime_resources: "history.tool.check_runtime_resources",
  chembl_lookup: "history.tool.chembl_lookup",
  pdb_lookup: "history.tool.pdb_lookup",
  compare_poses: "history.tool.compare_poses",
  explain_evaluation: "history.tool.explain_evaluation",
  propose_iteration: "history.tool.propose_iteration",
  save_to_moldex: "history.tool.save_to_moldex",
  request_molcy_video: "history.tool.request_molcy_video",
  request_molcy_photos: "history.tool.request_molcy_photos",
};

const OK_STATUSES = new Set([
  "ok",
  "created",
  "applied",
  "exists",
  "started",
  "already_selected",
  "already_saved",
  "match",
  "match_stereo_unspecified",
]);
const WAIT_STATUSES = new Set(["awaiting_confirmation", "awaiting_approval"]);
const ABSTAIN_STATUSES = new Set(["not_found", "permission_denied", "unavailable", "ambiguous", "not_ready"]);

export function toolLabel(tool: string, t: (key: StringKey) => string): string {
  const key = TOOL_LABELS[tool];
  return key ? t(key) : tool;
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(1)} s`;
}

function stepTone(status: string): "running" | "ok" | "wait" | "warn" | "err" {
  if (status === "running") return "running";
  if (OK_STATUSES.has(status)) return "ok";
  if (WAIT_STATUSES.has(status)) return "wait";
  if (ABSTAIN_STATUSES.has(status)) return "warn";
  return "err";
}

function StepIcon({ tone }: { tone: ReturnType<typeof stepTone> }) {
  if (tone === "running") {
    return <span className="activity-spinner" aria-hidden="true" />;
  }
  if (tone === "ok") {
    return (
      <span className="activity-mark is-ok" aria-hidden="true">
        ✓
      </span>
    );
  }
  if (tone === "wait") {
    return (
      <span className="activity-mark is-wait" aria-hidden="true">
        ◐
      </span>
    );
  }
  if (tone === "warn") {
    return (
      <span className="activity-mark is-warn" aria-hidden="true">
        !
      </span>
    );
  }
  return (
    <span className="activity-mark is-err" aria-hidden="true">
      ×
    </span>
  );
}

function StepRows({ steps, t }: { steps: ActivityStep[]; t: (key: StringKey) => string }) {
  return (
    <ol className="activity-steps">
      {steps.map((step) => {
        const tone = stepTone(step.status);
        return (
          <li key={step.id} className={`activity-step tone-${tone}`}>
            <StepIcon tone={tone} />
            <div className="activity-step-body">
              <span className="activity-step-name">{toolLabel(step.tool, t)}</span>
              {step.detail && <span className="activity-step-detail">{step.detail}</span>}
            </div>
            <span className="activity-step-meta">
              {tone === "running"
                ? t("chat.activityRunning")
                : typeof step.duration_ms === "number"
                  ? formatDuration(step.duration_ms)
                  : tone === "wait"
                    ? t("chat.activityWaiting")
                    : tone === "warn"
                      ? t("chat.activityAbstained")
                      : tone === "err"
                        ? t("chat.activityFailed")
                        : t("chat.activityDone")}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

export function LiveActivityCard({
  headline,
  steps,
  startedAt,
  onStop,
  t,
}: {
  headline: string;
  steps: ActivityStep[];
  startedAt: number;
  onStop: () => void;
  t: (key: StringKey) => string;
}) {
  const [elapsedMs, setElapsedMs] = useState(() => Math.max(0, Date.now() - startedAt));
  const [expanded, setExpanded] = useState(true);

  useEffect(() => {
    setElapsedMs(Math.max(0, Date.now() - startedAt));
    const timer = window.setInterval(() => {
      setElapsedMs(Math.max(0, Date.now() - startedAt));
    }, 200);
    return () => window.clearInterval(timer);
  }, [startedAt]);

  return (
    <li className="activity-card" aria-label={t("chat.activityLabel")}>
      <div className="activity-head">
        <button
          type="button"
          className="activity-head-left activity-toggle"
          onClick={() => setExpanded((open) => !open)}
          aria-expanded={expanded}
          disabled={steps.length === 0}
        >
          <span className="activity-pulse" aria-hidden="true" />
          <span className="activity-headline">{headline}</span>
          {steps.length > 0 && (
            <span className="activity-chevron" aria-hidden="true">
              {expanded ? "▾" : "▸"}
            </span>
          )}
        </button>
        <div className="activity-head-right">
          <span className="activity-elapsed">{(elapsedMs / 1000).toFixed(1)}s</span>
          <button type="button" className="btn-sm btn-ghost" onClick={onStop}>
            {t("chat.stop")}
          </button>
        </div>
      </div>
      {expanded && steps.length > 0 && <StepRows steps={steps} t={t} />}
    </li>
  );
}

export function ActivitySummary({
  steps,
  latencyMs,
  t,
}: {
  steps: ActivityStep[];
  latencyMs?: number;
  t: (key: StringKey) => string;
}) {
  if (steps.length === 0) return null;
  const count = steps.length;
  const unit = count === 1 ? t("chat.activityStep") : t("chat.activitySteps");
  const hasWarn = steps.some((s) => stepTone(s.status) === "warn" || stepTone(s.status) === "err");
  return (
    <details className="activity-summary">
      <summary>
        <span className={`activity-summary-dot ${hasWarn ? "is-warn" : "is-ok"}`} aria-hidden="true">
          {hasWarn ? "!" : "✓"}
        </span>
        <span>
          {count} {unit}
          {typeof latencyMs === "number" && latencyMs > 0 ? ` · ${formatDuration(latencyMs)}` : ""}
        </span>
      </summary>
      <StepRows steps={steps} t={t} />
    </details>
  );
}
