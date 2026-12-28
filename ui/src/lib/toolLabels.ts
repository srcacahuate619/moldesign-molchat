import type { StringKey } from "./i18n";

/**
 * Single source of truth for MolChat tool names and step statuses across
 * Jobs (history/activity list) and LiveActivity (in-flight turn card).
 * Guarded by `toolLabels.test.ts` so no tool or status leaks raw snake_case.
 */
export const TOOL_LABELS: Record<string, StringKey> = {
  create_case: "history.tool.create_case",
  search_receptors: "history.tool.search_receptors",
  pick_random_receptor: "history.tool.pick_random_receptor",
  pubchem_lookup: "history.tool.pubchem_lookup",
  load_case_smiles: "history.tool.load_case_smiles",
  assign_case_receptor: "history.tool.assign_case_receptor",
  evaluate_case: "history.tool.evaluate_case",
  compute_properties: "history.tool.compute_properties",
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
  chembl_lookup: "history.tool.chembl_lookup",
  pdb_lookup: "history.tool.pdb_lookup",
  check_runtime_resources: "history.tool.check_runtime_resources",
  compare_poses: "history.tool.compare_poses",
  explain_evaluation: "history.tool.explain_evaluation",
  propose_iteration: "history.tool.propose_iteration",
  save_to_moldex: "history.tool.save_to_moldex",
  request_molcy_video: "history.tool.request_molcy_video",
  request_molcy_photos: "history.tool.request_molcy_photos",
  get_molcy_video_status: "history.tool.get_molcy_video_status",
  verify_editor_structure: "history.tool.verify_editor_structure",
  show_property_comparison: "history.tool.show_property_comparison",
  suggest_next_actions: "history.tool.suggest_next_actions",
  propose_target_variant: "history.tool.propose_target_variant",
  search_external_receptors: "history.tool.search_external_receptors",
  propose_external_receptor_import: "history.tool.propose_external_receptor_import",
};

export const STEP_LABELS: Record<string, StringKey> = {
  ok: "jobs.stepOk",
  created: "jobs.stepCreated",
  applied: "jobs.stepApplied",
  exists: "jobs.stepExists",
  already_selected: "jobs.stepAlreadySelected",
  already_saved: "jobs.stepAlreadySaved",
  started: "jobs.stepEvaluationStarted",
  started_unregistered: "jobs.stepEvaluationUnregistered",
  awaiting_confirmation: "jobs.stepAwaitingConfirmation",
  awaiting_approval: "jobs.stepAwaitingConfirmation",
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

export function toolLabel(tool: string, t: (key: StringKey) => string): string {
  const key = TOOL_LABELS[tool];
  return key ? t(key) : tool;
}

export function stepLabel(status: string, t: (key: StringKey) => string): string {
  const key = STEP_LABELS[status];
  return key ? t(key) : status;
}
