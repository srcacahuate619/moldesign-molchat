import { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  api,
  type CatalogEntry,
  type Plan,
  type SavedPlan,
  type SavedPlanParams,
} from "../lib/api";
import type { Locale, StringKey } from "../lib/i18n";
import { ChevronIcon, CopyIcon, PlayIcon, PlusIcon, ShieldIcon, TrashIcon } from "./Icons";

interface ProtocolDraft {
  id: string;
  persisted: boolean;
  name: string;
  description: string;
  kind: SavedPlan["kind"];
  params: SavedPlanParams;
}

function starterTemplates(locale: Locale): ProtocolDraft[] {
  if (locale === "en") {
    return [
      {
        id: "tpl-iteration",
        persisted: false,
        name: "Consecutive series with stop rule",
        description: "Evaluates ligands one by one against a PDB target and stops when one meets the Vina threshold and physical checks.",
        kind: "iteration",
        params: {
          case_name: "VMAT2-series",
          pdb_id: "8T69",
          ligands: ["aspirin", "ketanserin", "valbenazine"],
          threshold_kcal: -9.0,
          stop: "first",
          save: true,
          video: false,
          preparation: true,
          package: true,
        },
      },
      {
        id: "tpl-compare",
        persisted: false,
        name: "RDKit vs PubChem property audit",
        description: "Looks up reference compounds in PubChem and compares canonical structure and descriptors locally.",
        kind: "comparison",
        params: {
          ligands: ["tetrabenazine", "deutetrabenazine"],
        },
      },
    ];
  }
  return [
    {
      id: "tpl-iteration",
      persisted: false,
      name: "Barrido de serie con regla de parada",
      description: "Evalúa ligandos uno por uno contra un receptor PDB y se detiene cuando uno cumple el umbral Vina y los controles físicos.",
      kind: "iteration",
      params: {
        case_name: "VMAT2-serie",
        pdb_id: "8T69",
        ligands: ["aspirin", "ketanserin", "valbenazine"],
        threshold_kcal: -9.0,
        stop: "first",
        save: true,
        video: false,
        preparation: true,
        package: true,
      },
    },
    {
      id: "tpl-compare",
      persisted: false,
      name: "Auditoría de propiedades RDKit vs PubChem",
      description: "Consulta referencias en PubChem y contrasta estructura canónica y descriptores calculados en MolDesign.",
      kind: "comparison",
      params: {
        ligands: ["tetrabenazine", "deutetrabenazine"],
      },
    },
  ];
}

function compileProtocolPrompt(draft: ProtocolDraft, locale: Locale): string {
  const ligands = (draft.params.ligands ?? []).filter((x) => x.trim()).join(", ");
  if (draft.kind === "comparison") {
    return locale === "en"
      ? `Compare PubChem and MolDesign (RDKit) properties for these molecules and verify canonical structure identity: ${ligands}.`
      : `Compara las propiedades de PubChem y MolDesign (RDKit) para estas moléculas y verifica la identidad de su estructura canónica: ${ligands}.`;
  }
  const caseName = draft.params.case_name?.trim() || "serie-molchat";
  const pdb = draft.params.pdb_id?.trim() || "8T69";
  const threshold = draft.params.threshold_kcal ?? -8.5;
  const actions: string[] = [];
  if (draft.params.save) actions.push(locale === "en" ? "save to Moldex" : "guardar en Moldex");
  if (draft.params.video) actions.push(locale === "en" ? "render a search video in Molcy" : "generar un vídeo de búsqueda en Molcy");
  if (draft.params.preparation) actions.push(locale === "en" ? "run the Preparation audit" : "hacer la auditoría en Preparación");
  if (draft.params.package) actions.push(locale === "en" ? "package everything in a single ZIP" : "empaquetar todo en un único ZIP");
  const extras = actions.length > 0
    ? locale === "en"
      ? ` If a candidate qualifies, ${actions.join(", ")}.`
      : ` Si una molécula cumple, ${actions.join(", ")}.`
    : "";
  return locale === "en"
    ? `Prepare an iteration plan for case "${caseName}" on receptor ${pdb} evaluating one by one: ${ligands}, with Vina threshold ${threshold} kcal/mol and physical checks.${extras} Leave the approval card ready without executing yet.`
    : `Prepara un plan de iteración para el caso «${caseName}» con el receptor ${pdb} evaluando una por una estas moléculas: ${ligands}, con umbral de Vina ${threshold} kcal/mol y controles físicos.${extras} Deja la tarjeta lista para mi aprobación sin ejecutar todavía.`;
}

export default function Plans({
  token,
  catalog,
  locale = "es",
  t,
  onSessionInvalid,
  onRunInChat,
  onExecuted,
}: {
  token: string;
  catalog: CatalogEntry[];
  locale?: Locale;
  t: (key: StringKey) => string;
  onSessionInvalid: () => void;
  onRunInChat?: (prompt: string) => void;
  onExecuted: (execId: string) => void;
}) {
  // Reusable parameterized protocols state
  const [saved, setSaved] = useState<SavedPlan[]>([]);
  const [selectedId, setSelectedId] = useState<string>("tpl-iteration");
  const [draft, setDraft] = useState<ProtocolDraft>(() => starterTemplates(locale)[0]);
  const [newLigand, setNewLigand] = useState("");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [savingProtocol, setSavingProtocol] = useState(false);

  // Free-form goal planner state (preserves POST /v1/plans & Plans.test.tsx)
  const [goal, setGoal] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [digest, setDigest] = useState("");
  const [approved, setApproved] = useState<string[]>([]);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const templates = useMemo(() => starterTemplates(locale), [locale]);
  const allProtocols = useMemo<ProtocolDraft[]>(
    () => [
      ...saved.map((item) => ({
        id: item.id,
        persisted: true,
        name: item.name,
        description: item.description,
        kind: item.kind,
        params: item.params,
      })),
      ...templates,
    ],
    [saved, templates],
  );

  useEffect(() => {
    let active = true;
    if (typeof api.listSavedPlans !== "function") return;
    void api
      .listSavedPlans(token)
      .then((items) => {
        if (!active) return;
        setSaved(items);
        if (items.length > 0) {
          const first = items[0];
          setSelectedId(first.id);
          setDraft({
            id: first.id,
            persisted: true,
            name: first.name,
            description: first.description,
            kind: first.kind,
            params: { ...first.params },
          });
        }
      })
      .catch(() => {
        /* Keep built-in templates usable even if saved-plans is absent on older sidecars */
      });
    return () => {
      active = false;
    };
  }, [token]);

  const selectProtocol = (item: ProtocolDraft) => {
    setSelectedId(item.id);
    setDraft({ ...item, params: { ...item.params, ligands: [...(item.params.ligands ?? [])] } });
    setSaveNotice(null);
  };

  const createBlankProtocol = () => {
    const fresh: ProtocolDraft = {
      id: `new-${Date.now()}`,
      persisted: false,
      name: locale === "en" ? "Custom protocol" : "Protocolo personalizado",
      description: "",
      kind: "iteration",
      params: {
        case_name: "caso-nuevo",
        pdb_id: "8T69",
        ligands: ["tetrabenazine"],
        threshold_kcal: -8.5,
        stop: "first",
        save: true,
        video: false,
        preparation: true,
        package: true,
      },
    };
    setSelectedId(fresh.id);
    setDraft(fresh);
    setSaveNotice(null);
  };

  const persistDraft = async () => {
    if (!draft.name.trim() || savingProtocol) return;
    setSavingProtocol(true);
    setError(null);
    setSaveNotice(null);
    try {
      if (draft.persisted) {
        const updated = await api.updateSavedPlan(token, draft.id, {
          name: draft.name.trim(),
          description: draft.description,
          kind: draft.kind,
          params: draft.params,
        });
        setSaved((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      } else {
        const created = await api.createSavedPlan(token, {
          name: draft.name.trim(),
          description: draft.description,
          kind: draft.kind,
          params: draft.params,
        });
        setSaved((prev) => [created, ...prev]);
        setSelectedId(created.id);
        setDraft({
          id: created.id,
          persisted: true,
          name: created.name,
          description: created.description,
          kind: created.kind,
          params: { ...created.params },
        });
      }
      setSaveNotice(t("plans.savedOk"));
    } catch (err) {
      fail(err);
    } finally {
      setSavingProtocol(false);
    }
  };

  const removeProtocol = async () => {
    if (!draft.persisted || savingProtocol) return;
    setSavingProtocol(true);
    try {
      await api.deleteSavedPlan(token, draft.id);
      const remaining = saved.filter((p) => p.id !== draft.id);
      setSaved(remaining);
      const fallback = remaining[0]
        ? {
            id: remaining[0].id,
            persisted: true,
            name: remaining[0].name,
            description: remaining[0].description,
            kind: remaining[0].kind,
            params: { ...remaining[0].params },
          }
        : templates[0];
      selectProtocol(fallback);
    } catch (err) {
      fail(err);
    } finally {
      setSavingProtocol(false);
    }
  };

  const addLigand = () => {
    const clean = newLigand.trim();
    const list = draft.params.ligands ?? [];
    if (!clean || list.length >= 12) return;
    setDraft((prev) => ({
      ...prev,
      params: { ...prev.params, ligands: [...(prev.params.ligands ?? []), clean] },
    }));
    setNewLigand("");
  };

  const removeLigand = (idx: number) => {
    setDraft((prev) => ({
      ...prev,
      params: {
        ...prev.params,
        ligands: (prev.params.ligands ?? []).filter((_, i) => i !== idx),
      },
    }));
  };

  // Free-form planner helpers
  const risks = useMemo(() => {
    const map = new Map<string, string>();
    for (const entry of catalog) map.set(entry.name, entry.risk);
    return map;
  }, [catalog]);

  const sensitive = useMemo(
    () =>
      (plan?.steps ?? [])
        .filter((step) => (risks.get(step.capability) ?? "read") !== "read")
        .map((step) => step.id),
    [plan, risks],
  );

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) onSessionInvalid();
    else setError(err instanceof Error ? err.message : t("error.generic"));
  };

  const propose = async () => {
    if (!goal.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.proposePlan(token, goal.trim());
      setPlan(result.plan);
      setDigest(result.digest);
      setApproved([]);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const execute = async () => {
    if (!plan || busy) return;
    setBusy(true);
    setError(null);
    try {
      const submitted = await api.submitExecution(token, plan, {
        approval_digest: digest,
        approved_steps: approved,
      });
      onExecuted(submitted.id);
    } catch (err) {
      fail(err);
    } finally {
      setBusy(false);
    }
  };

  const toggle = (id: string) =>
    setApproved((prev) => (prev.includes(id) ? prev.filter((s) => s !== id) : [...prev, id]));

  const copyDigest = () => {
    if (!digest) return;
    void navigator.clipboard?.writeText(digest).catch(() => {});
    setCopiedDigest(true);
    setTimeout(() => setCopiedDigest(false), 1500);
  };

  const ligands = draft.params.ligands ?? [];

  return (
    <section className="panel-view plans" aria-label={t("nav.plans")}>
      <h2 className="visually-hidden">{t("nav.plans")}</h2>

      {/* 1. Reusable Parameterized Protocols */}
      <div className="section-intro">
        <div>
          <h3 className="section-intro-title">{t("plans.savedTitle")}</h3>
          <p className="section-intro-sub">{t("plans.savedSubtitle")}</p>
        </div>
        <button
          type="button"
          className="btn-ghost btn-sm btn-inline"
          onClick={createBlankProtocol}
        >
          <PlusIcon />
          <span>{t("plans.newProtocol")}</span>
        </button>
      </div>

      <div className="protocol-list">
        {allProtocols.map((item) => {
          const active = item.id === selectedId;
          const count = item.params.ligands?.length ?? 0;
          return (
            <button
              key={item.id}
              type="button"
              className={`protocol-item ${active ? "active" : ""}`}
              onClick={() => selectProtocol(item)}
            >
              <div style={{ minWidth: 0 }}>
                <span className="protocol-item-title">{item.name}</span>
                <span className="protocol-item-meta">
                  {item.params.pdb_id ? `${item.params.pdb_id} · ` : ""}
                  {count} {t("plans.varLigands").toLowerCase()}
                </span>
              </div>
              <span className={`pill ${item.persisted ? "pill-accent" : ""}`}>
                {t(item.persisted ? "plans.savedBadge" : "plans.templateBadge")}
              </span>
            </button>
          );
        })}
      </div>

      {/* Parameter Form for Selected Protocol */}
      <article className="card card-flush">
        <div className="protocol-editor-head">
          <strong style={{ fontSize: 12.5 }}>{draft.name}</strong>
          <span className="pill pill-ok">{t("plans.noWritesYet")}</span>
        </div>
        <div className="protocol-editor-body">
          <div className="field">
            <label htmlFor="proto-name">{t("plans.varName")}</label>
            <input
              id="proto-name"
              value={draft.name}
              onChange={(e) => setDraft((prev) => ({ ...prev, name: e.target.value }))}
            />
          </div>

          {draft.kind === "iteration" && (
            <>
              <div className="field">
                <label htmlFor="proto-case">{t("plans.varCase")}</label>
                <input
                  id="proto-case"
                  value={draft.params.case_name ?? ""}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      params: { ...prev.params, case_name: e.target.value },
                    }))
                  }
                />
              </div>
              <div className="field-grid">
                <div className="field">
                  <label htmlFor="proto-pdb">{t("plans.varReceptor")}</label>
                  <input
                    id="proto-pdb"
                    className="mono"
                    value={draft.params.pdb_id ?? ""}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        params: { ...prev.params, pdb_id: e.target.value },
                      }))
                    }
                  />
                </div>
                <div className="field">
                  <label htmlFor="proto-threshold">{t("plans.varThreshold")}</label>
                  <input
                    id="proto-threshold"
                    type="number"
                    step="0.5"
                    max="0"
                    min="-30"
                    className="mono"
                    value={draft.params.threshold_kcal ?? -8.5}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        params: { ...prev.params, threshold_kcal: Number(e.target.value) },
                      }))
                    }
                  />
                </div>
              </div>
            </>
          )}

          {/* Editable Ligands */}
          <div className="field">
            <span className="field-label">
              {t("plans.varLigands")} <span className="mono dim">({ligands.length}/12)</span>
            </span>
            <div className="chip-list">
              {ligands.map((lig, i) => (
                <span key={`${lig}-${i}`} className="ligand-chip">
                  <span>{lig}</span>
                  <button
                    type="button"
                    aria-label={`${t("plans.deletePlan")} ${lig}`}
                    onClick={() => removeLigand(i)}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
            <div className="inline-add">
              <input
                value={newLigand}
                onChange={(e) => setNewLigand(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    addLigand();
                  }
                }}
                placeholder={t("plans.addLigandPlaceholder")}
              />
              <button type="button" className="btn-ghost btn-sm" onClick={addLigand}>
                {t("plans.addLigand")}
              </button>
            </div>
          </div>

          {draft.kind === "iteration" && (
            <div className="toggle-box">
              <span className="field-label">{t("plans.postActions")}</span>
              <div className="filter-row">
                {(
                  [
                    ["save", t("plans.optMoldex")],
                    ["video", t("plans.optVideo")],
                    ["preparation", t("plans.optPrep")],
                    ["package", t("plans.optPackage")],
                  ] as const
                ).map(([key, label]) => {
                  const active = Boolean(draft.params[key]);
                  return (
                    <button
                      key={key}
                      type="button"
                      className={`filter-pill ${active ? "active" : ""}`}
                      aria-pressed={active}
                      onClick={() =>
                        setDraft((prev) => ({
                          ...prev,
                          params: { ...prev.params, [key]: !active },
                        }))
                      }
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {saveNotice && (
            <p role="status" className="pill pill-ok" style={{ alignSelf: "flex-start" }}>
              {saveNotice}
            </p>
          )}

          <div className="action-buttons" style={{ marginTop: 2 }}>
            {onRunInChat && (
              <button
                type="button"
                className="btn-primary btn-inline"
                disabled={ligands.length === 0}
                onClick={() => onRunInChat(compileProtocolPrompt(draft, locale))}
              >
                <PlayIcon />
                <span>{t("plans.runInChat")}</span>
              </button>
            )}
            <button
              type="button"
              className="btn-ghost btn-sm"
              disabled={!draft.name.trim() || savingProtocol}
              onClick={() => void persistDraft()}
            >
              {t(draft.persisted ? "plans.savePlan" : "plans.saveAsNew")}
            </button>
            {draft.persisted && (
              <button
                type="button"
                className="btn-danger btn-sm btn-inline"
                disabled={savingProtocol}
                onClick={() => void removeProtocol()}
              >
                <TrashIcon />
                <span>{t("plans.deletePlan")}</span>
              </button>
            )}
          </div>
        </div>
      </article>

      {/* 2. Free-form Goal Planner (SHA-256 auditable tool plan) */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div>
          <h3 className="section-intro-title">{t("plans.freeTitle")}</h3>
          <p className="section-intro-sub">{t("plans.freeSubtitle")}</p>
        </div>

        <form
          className="plan-composer"
          onSubmit={(event) => {
            event.preventDefault();
            void propose();
          }}
        >
          <label>
            <span className="visually-hidden">{t("plans.goal")}</span>
            <textarea
              rows={2}
              value={goal}
              onChange={(event) => setGoal(event.target.value)}
              placeholder={t("plans.goal")}
              disabled={busy}
            />
          </label>
          <div className="plan-composer-foot">
            <span className="pill pill-ok">
              <ShieldIcon />
              <span>{t("plans.noWritesYet")}</span>
            </span>
            <button
              type="submit"
              className="btn-primary btn-sm"
              disabled={busy || !goal.trim()}
            >
              {t("plans.propose")}
            </button>
          </div>
        </form>

        {error && (
          <p role="alert" className="error" style={{ margin: 0 }}>
            {error}
          </p>
        )}

        {plan && (
          <article className="plan-card">
            <div className="plan-card-head">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <strong style={{ fontSize: 12.5 }}>{plan.goal}</strong>
                <span className={`pill ${sensitive.length > 0 ? "pill-warn" : "pill-ok"}`}>
                  {sensitive.length > 0 ? `${sensitive.length} ${t("plans.risk")}` : "read-only"}
                </span>
              </div>
              <div className="plan-card-digest-row">
                <span className="muted">
                  {t("plans.digest")}: <span className="digest">{digest}</span>
                </span>
                <button
                  type="button"
                  className="btn-ghost btn-sm btn-inline"
                  onClick={copyDigest}
                >
                  <CopyIcon />
                  <span>{t(copiedDigest ? "plans.copiedDigest" : "plans.copyDigest")}</span>
                </button>
              </div>
            </div>

            <ol className="plan-steps">
              {plan.steps.map((step, index) => {
                const risk = risks.get(step.capability) ?? "?";
                const isSensitive = sensitive.includes(step.id);
                const argEntries = Object.entries(step.arguments ?? {});
                return (
                  <li key={step.id} className="plan-step">
                    <span className="plan-step-index">{index + 1}</span>
                    <div className="plan-step-box">
                      <div className="plan-step-head">
                        <span>
                          <strong>{step.id}</strong>{" "}
                          <span className="mono" style={{ fontSize: 11.5 }}>{step.capability}</span>
                        </span>
                        <span className={`pill ${risk === "read" ? "pill-ok" : "pill-warn"}`}>
                          {t("plans.risk")}: {risk}
                        </span>
                      </div>
                      {step.rationale && (
                        <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                          {step.rationale}
                        </p>
                      )}
                      {argEntries.length > 0 && (
                        <div className="plan-step-args">
                          {argEntries.map(([k, v]) => (
                            <span key={k} className="arg-chip">
                              <span className="dim">{k}:</span>{" "}
                              {typeof v === "string" ? v : JSON.stringify(v)}
                            </span>
                          ))}
                        </div>
                      )}
                      {isSensitive && (
                        <label className="approve-check">
                          <input
                            type="checkbox"
                            checked={approved.includes(step.id)}
                            onChange={() => toggle(step.id)}
                          />
                          <span>{step.id}</span>
                        </label>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="plan-card-foot">
              <span className="muted" style={{ fontSize: 11.5 }}>
                {sensitive.length === 0 ? t("plans.readOnly") : t("plans.sensitive")}
              </span>
              <button
                type="button"
                className="btn-primary btn-sm"
                onClick={() => void execute()}
                disabled={busy}
              >
                {t("plans.execute")}
              </button>
            </div>
          </article>
        )}

        {/* Capabilities Catalog Drawer (uses catalog prop!) */}
        {catalog.length > 0 && (
          <div>
            <button
              type="button"
              className="btn-ghost btn-sm btn-inline"
              style={{ width: "100%", justifyContent: "space-between" }}
              aria-expanded={showCatalog}
              onClick={() => setShowCatalog((v) => !v)}
            >
              <span>
                {t("plans.capabilities")} <span className="mono dim">({catalog.length})</span>
              </span>
              <span
                style={{
                  display: "inline-flex",
                  transform: showCatalog ? "rotate(180deg)" : "none",
                }}
              >
                <ChevronIcon />
              </span>
            </button>
            {showCatalog && (
              <div className="catalog-list">
                {catalog.map((entry) => (
                  <div key={entry.name} className="catalog-row">
                    <div>
                      <div className="mono" style={{ fontWeight: 600 }}>{entry.name}</div>
                      {entry.description && (
                        <div className="muted" style={{ fontSize: 11 }}>{entry.description}</div>
                      )}
                    </div>
                    <span className={`pill ${entry.risk === "read" ? "pill-ok" : "pill-warn"}`}>
                      {entry.risk}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
