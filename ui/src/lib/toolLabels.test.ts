import { describe, expect, it } from "vitest";
import { strings, type StringKey } from "./i18n";
import { STEP_LABELS, TOOL_LABELS, stepLabel, toolLabel } from "./toolLabels";

describe("H2-07: mapa unificado de etiquetas de herramientas y pasos", () => {
  it("cubre todas las herramientas y estados esperados en español e inglés sin fugas snake_case", () => {
    const dictEs = strings("es");
    const dictEn = strings("en");
    const tEs = (key: StringKey) => dictEs[key];
    const tEn = (key: StringKey) => dictEn[key];

    for (const [tool, key] of Object.entries(TOOL_LABELS)) {
      const es = tEs(key);
      const en = tEn(key);
      expect(es, `ES missing for ${tool}`).toBeTruthy();
      expect(en, `EN missing for ${tool}`).toBeTruthy();
      expect(es).not.toBe(key);
      expect(en).not.toBe(key);
      expect(toolLabel(tool, tEs)).toBe(es);
    }

    for (const [status, key] of Object.entries(STEP_LABELS)) {
      const es = tEs(key);
      const en = tEn(key);
      expect(es, `ES missing for status ${status}`).toBeTruthy();
      expect(en, `EN missing for status ${status}`).toBeTruthy();
      expect(es).not.toBe(key);
      expect(en).not.toBe(key);
      expect(stepLabel(status, tEs)).toBe(es);
    }

    // Regression checks from Ronda 4 (H2-07)
    expect(TOOL_LABELS.request_molcy_photos).toBeDefined();
    expect(TOOL_LABELS.audit_case_preparation).toBeDefined();
    expect(TOOL_LABELS.propose_target_variant).toBeDefined();
    expect(TOOL_LABELS.search_external_receptors).toBeDefined();
    expect(TOOL_LABELS.propose_external_receptor_import).toBeDefined();
    expect(STEP_LABELS.awaiting_confirmation).toBeDefined();
    expect(STEP_LABELS.awaiting_approval).toBeDefined();
  });
});
