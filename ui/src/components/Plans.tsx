import { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  api,
  type CatalogEntry,
  type Plan,
  type SavedPlan,
  type SavedPlanParams,
} from "../lib/api";
import {
  isHostedInMolDesign,
  listCasesInHost,
  pickReceptorInHost,
  type HostCaseItem,
} from "../lib/planHost";
import type { Locale, StringKey } from "../lib/i18n";
import { ChevronIcon, CopyIcon, PlayIcon, PlusIcon, ShieldIcon, TrashIcon } from "./Icons";

const NEW_CASE_VALUE = "__new__";

interface ProtocolDraft {
  id: string;
  persisted: boolean;
  name: string;
  description: string;
  kind: SavedPlan["kind"];
  params: SavedPlanParams;
}

function toDraft(item: SavedPlan): ProtocolDraft {
  return {
    id: item.id,
    persisted: true,
    name: item.name,
    description: item.description,
    kind: item.kind,
    params: {
      ...item.params,
      ligands: [...(item.params.ligands ?? [])],
    },
  };
}

function compileProtocolPrompt(
  draft: ProtocolDraft,
  locale: Locale,
  caseMode: "existing" | "new",
): string {
  const ligands = (draft.params.ligands ?? []).filter((x) => x.trim()).join(", ");
  if (draft.kind === "comparison") {
    return locale === "en"
      ? `Compare PubChem and MolDesign (RDKit) properties for these molecules and verify canonical structure identity: ${ligands}.`
      : `Compara las propiedades de PubChem y MolDesign (RDKit) para estas moléculas y verifica la identidad de su estructura canónica: ${ligands}.`;
  }
  const caseName = draft.params.case_name?.trim() || "";
  const pdb = draft.params.pdb_id?.trim() || "";
  const threshold = draft.params.threshold_kcal ?? -8.5;
  const actions: string[] = [];
  if (draft.params.save) actions.push(locale === "en" ? "save to Moldex" : "guardar en Moldex");
  if (draft.params.video) actions.push(locale === "en" ? "render a search video in Molcy" : "generar un vídeo de búsqueda en Molcy");
  if (draft.params.photos) actions.push(locale === "en" ? "prepare a Molcy photo session (CPU)" : "preparar un estudio de fotos en Molcy (CPU)");
  if (draft.params.preparation) actions.push(locale === "en" ? "run the Preparation audit" : "hacer la auditoría en Preparación");
  if (draft.params.package) actions.push(locale === "en" ? "package everything in a single ZIP" : "empaquetar todo en un único ZIP");
  const extras =
    actions.length > 0
      ? locale === "en"
        ? ` If a candidate qualifies, ${actions.join(", ")}.`
        : ` Si una molécula cumple, ${actions.join(", ")}.`
      : "";

  if (caseMode === "existing" && caseName) {
    return locale === "en"
      ? `Use the existing case "${caseName}" (do not create a new case) and prepare an iteration plan on receptor ${pdb} evaluating one by one: ${ligands}, with Vina threshold ${threshold} kcal/mol and physical checks.${extras} Leave the approval card ready without executing yet.`
      : `Usa el caso existente «${caseName}» (sin crear un caso nuevo) y prepara un plan de iteración con el receptor ${pdb} evaluando una por una estas moléculas: ${ligands}, con umbral de Vina ${threshold} kcal/mol y controles físicos.${extras} Deja la tarjeta lista para mi aprobación sin ejecutar todavía.`;
  }
  return locale === "en"
    ? `Create the new case "${caseName}" and prepare an iteration plan on receptor ${pdb} evaluating one by one: ${ligands}, with Vina threshold ${threshold} kcal/mol and physical checks.${extras} Leave the approval card ready without executing yet.`
    : `Crea el caso nuevo «${caseName}» y prepara un plan de iteración con el receptor ${pdb} evaluando una por una estas moléculas: ${ligands}, con umbral de Vina ${threshold} kcal/mol y controles físicos.${extras} Deja la tarjeta lista para mi aprobación sin ejecutar todavía.`;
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
  const hosted = isHostedInMolDesign();

  // Saved user plans (no prefabricated templates)
  const [saved, setSaved] = useState<SavedPlan[]>([]);
  const [draft, setDraft] = useState<ProtocolDraft | null>(null);
  const [hostCases, setHostCases] = useState<HostCaseItem[] | null>(null);
  const [loadingCases, setLoadingCases] = useState(false);
  const [pickingReceptor, setPickingReceptor] = useState(false);
  const [newLigand, setNewLigand] = useState("");
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [savingProtocol, setSavingProtocol] = useState(false);

  // Free-form goal planner state (preserves POST /v1/plans & SHA-256 execution)
  const [goal, setGoal] = useState("");
  const [plan, setPlan] = useState<Plan | null>(null);
  const [digest, setDigest] = useState("");
  const [approved, setApproved] = useState<string[]>([]);
  const [copiedDigest, setCopiedDigest] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Load persisted plans
  useEffect(() => {
    let active = true;
    if (typeof api.listSavedPlans !== "function") return;
    void api
      .listSavedPlans(token)
      .then((items) => {
        if (!active) return;
        setSaved(items);
      })
      .catch(() => {
        /* Keep panel usable even if saved-plans is absent on older sidecars */
      });
    return () => {
      active = false;
    };
  }, [token]);

  // Load real existing cases from MolDesign host (deterministic selection)
  useEffect(() => {
    if (!hosted) return;
    let active = true;
    setLoadingCases(true);
    void listCasesInHost()
      .then((items) => {
        if (!active) return;
        setHostCases(items);
        if (items && items.length > 0) {
          setDraft((prev) =>
            prev && !prev.persisted && !prev.params.case_name
              ? {
                  ...prev,
                  params: { ...prev.params, case_mode: "existing", case_name: items[0].name },
                }
              : prev,
          );
        }
      })
      .finally(() => {
        if (active) setLoadingCases(false);
      });
    return () => {
      active = false;
    };
  }, [hosted]);

  const openSavedPlan = (item: SavedPlan) => {
    const next = toDraft(item);
    setDraft(next);
    setSaveNotice(null);
  };

  const createBlankProtocol = () => {
    const firstCase = hostCases && hostCases.length > 0 ? hostCases[0].name : "";
    const fresh: ProtocolDraft = {
      id: `new-${Date.now()}`,
      persisted: false,
      name: "",
      description: "",
      kind: "iteration",
      params: {
        case_mode: firstCase ? "existing" : "new",
        case_name: firstCase,
        pdb_id: "",
        receptor_name: "",
        ligands: [],
        threshold_kcal: -8.5,
        stop: "first",
        save: true,
        video: false,
        photos: false,
        preparation: true,
        package: true,
      },
    };
    setDraft(fresh);
    setSaveNotice(null);
  };

  const fail = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) onSessionInvalid();
    else setError(err instanceof Error ? err.message : t("error.generic"));
  };

  const persistDraft = async () => {
    if (!draft || !draft.name.trim() || savingProtocol) return;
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
        setDraft(toDraft(updated));
      } else {
        const created = await api.createSavedPlan(token, {
          name: draft.name.trim(),
          description: draft.description,
          kind: draft.kind,
          params: draft.params,
        });
        setSaved((prev) => [created, ...prev]);
        setDraft(toDraft(created));
      }
      setSaveNotice(t("plans.savedOk"));
    } catch (err) {
      fail(err);
    } finally {
      setSavingProtocol(false);
    }
  };

  const removeProtocol = async () => {
    if (!draft || !draft.persisted || savingProtocol) return;
    setSavingProtocol(true);
    try {
      await api.deleteSavedPlan(token, draft.id);
      const remaining = saved.filter((p) => p.id !== draft.id);
      setSaved(remaining);
      setDraft(remaining[0] ? toDraft(remaining[0]) : null);
    } catch (err) {
      fail(err);
    } finally {
      setSavingProtocol(false);
    }
  };

  const handleOpenReceptorCatalog = async () => {
    if (!draft || pickingReceptor) return;
    setPickingReceptor(true);
    try {
      const picked = await pickReceptorInHost(draft.params.pdb_id);
      if (picked.status === "picked" && picked.pdb_id) {
        setDraft((prev) =>
          prev
            ? {
                ...prev,
                params: {
                  ...prev.params,
                  pdb_id: picked.pdb_id,
                  receptor_name: picked.name ?? "",
                },
              }
            : prev,
        );
      }
    } finally {
      setPickingReceptor(false);
    }
  };

  const addLigand = () => {
    if (!draft) return;
    const clean = newLigand.trim();
    const list = draft.params.ligands ?? [];
    if (!clean || list.length >= 12) return;
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            params: { ...prev.params, ligands: [...(prev.params.ligands ?? []), clean] },
          }
        : prev,
    );
    setNewLigand("");
  };

  const removeLigand = (idx: number) => {
    setDraft((prev) =>
      prev
        ? {
            ...prev,
            params: {
              ...prev.params,
              ligands: (prev.params.ligands ?? []).filter((_, i) => i !== idx),
            },
          }
        : prev,
    );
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

  // Determine case mode & select value cleanly for current draft
  const existingCaseNames = useMemo(
    () => (hostCases ?? []).map((item) => item.name),
    [hostCases],
  );
  const effectiveCaseMode: "existing" | "new" = useMemo(() => {
    if (!draft) return "new";
    if (!hosted || hostCases === null) return "new";
    if (draft.params.case_mode === "new") return "new";
    if (draft.params.case_name && existingCaseNames.includes(draft.params.case_name)) {
      return "existing";
    }
    if (draft.params.case_mode === "existing" && existingCaseNames.length > 0) {
      return "existing";
    }
    return "new";
  }, [draft, hosted, hostCases, existingCaseNames]);

  const caseSelectValue =
    effectiveCaseMode === "new"
      ? NEW_CASE_VALUE
      : draft?.params.case_name && existingCaseNames.includes(draft.params.case_name)
        ? draft.params.case_name
        : existingCaseNames[0] ?? NEW_CASE_VALUE;

  const ligands = draft?.params.ligands ?? [];
  const canLaunch =
    Boolean(draft) &&
    ligands.length > 0 &&
    (draft?.kind !== "iteration" ||
      (Boolean(draft.params.case_name?.trim()) && Boolean(draft.params.pdb_id?.trim())));

  return (
    <section className="panel-view plans" aria-label={t("nav.plans")}>
      <h2 className="visually-hidden">{t("nav.plans")}</h2>

      {/* 1. User's Saved Reusable Plans (zero prefabricated templates) */}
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

      {saved.length > 0 ? (
        <div className="protocol-list">
          {saved.map((item) => {
            const active = draft?.id === item.id;
            const count = item.params.ligands?.length ?? 0;
            return (
              <button
                key={item.id}
                type="button"
                className={`protocol-item ${active ? "active" : ""}`}
                onClick={() => openSavedPlan(item)}
              >
                <div style={{ minWidth: 0 }}>
                  <span className="protocol-item-title">{item.name}</span>
                  <span className="protocol-item-meta">
                    {item.params.case_name ? `${item.params.case_name} · ` : ""}
                    {item.params.pdb_id ? `${item.params.pdb_id} · ` : ""}
                    {count} {t("plans.varLigands").toLowerCase()}
                  </span>
                </div>
                <span className="pill pill-accent">{t("plans.savedBadge")}</span>
              </button>
            );
          })}
        </div>
      ) : (
        !draft && (
          <div className="empty-card">
            <strong style={{ fontSize: 12.5 }}>{t("plans.emptyTitle")}</strong>
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              {t("plans.emptyNote")}
            </p>
            <button
              type="button"
              className="btn-primary btn-sm btn-inline"
              onClick={createBlankProtocol}
            >
              <PlusIcon />
              <span>{t("plans.newProtocol")}</span>
            </button>
          </div>
        )
      )}

      {/* Parameter Editor Card (opens when creating or editing a saved plan) */}
      {draft && (
        <article className="card card-flush">
          <div className="protocol-editor-head">
            <strong style={{ fontSize: 12.5, overflowWrap: "anywhere" }}>
              {draft.name.trim() || t("plans.newProtocol")}
            </strong>
            <div style={{ display: "flex", alignItems: "center", gap: 6, flex: "none" }}>
              <span className="pill pill-ok">{t("plans.noWritesYet")}</span>
              <button
                type="button"
                className="btn-ghost btn-sm"
                onClick={() => {
                  setDraft(null);
                  setSaveNotice(null);
                }}
              >
                {t("plans.closeEditor")}
              </button>
            </div>
          </div>
          <div className="protocol-editor-body">
            <div className="field">
              <label htmlFor="proto-name">{t("plans.varName")}</label>
              <input
                id="proto-name"
                value={draft.name}
                placeholder={t("plans.varName")}
                onChange={(e) => setDraft((prev) => (prev ? { ...prev, name: e.target.value } : prev))}
              />
            </div>

            {draft.kind === "iteration" && (
              <>
                {/* Deterministic Case Selector */}
                <div className="field">
                  <label htmlFor="proto-case-select">{t("plans.varCase")}</label>
                  {hosted && hostCases !== null ? (
                    <>
                      <select
                        id="proto-case-select"
                        value={caseSelectValue}
                        onChange={(e) => {
                          const val = e.target.value;
                          if (val === NEW_CASE_VALUE) {
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    params: {
                                      ...prev.params,
                                      case_mode: "new",
                                      case_name:
                                        existingCaseNames.includes(prev.params.case_name ?? "")
                                          ? ""
                                          : prev.params.case_name ?? "",
                                    },
                                  }
                                : prev,
                            );
                          } else {
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    params: {
                                      ...prev.params,
                                      case_mode: "existing",
                                      case_name: val,
                                    },
                                  }
                                : prev,
                            );
                          }
                        }}
                      >
                        {hostCases.map((c) => (
                          <option key={c.id} value={c.name}>
                            {c.name}
                          </option>
                        ))}
                        <option value={NEW_CASE_VALUE}>{t("plans.caseCreateNew")}</option>
                      </select>
                      {effectiveCaseMode === "new" && (
                        <input
                          id="proto-case-new"
                          aria-label={t("plans.caseNewPlaceholder")}
                          placeholder={t("plans.caseNewPlaceholder")}
                          value={draft.params.case_name ?? ""}
                          onChange={(e) =>
                            setDraft((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    params: {
                                      ...prev.params,
                                      case_mode: "new",
                                      case_name: e.target.value,
                                    },
                                  }
                                : prev,
                            )
                          }
                        />
                      )}
                    </>
                  ) : loadingCases ? (
                    <span className="muted" style={{ fontSize: 11.5 }}>
                      {t("plans.caseLoading")}
                    </span>
                  ) : (
                    <input
                      id="proto-case-select"
                      placeholder={t("plans.caseNewPlaceholder")}
                      value={draft.params.case_name ?? ""}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? {
                                ...prev,
                                params: {
                                  ...prev.params,
                                  case_mode: "new",
                                  case_name: e.target.value,
                                },
                              }
                            : prev,
                        )
                      }
                    />
                  )}
                </div>

                {/* Receptor via real MolDesign Catalog Modal (standalone falls back to PDB input) */}
                <div className="field">
                  <label htmlFor={hosted ? undefined : "proto-pdb"}>{t("plans.varReceptor")}</label>
                  {hosted ? (
                    <div className="receptor-picker-box">
                      <div className="receptor-picker-value">
                        {draft.params.pdb_id ? (
                          <>
                            <strong>{draft.params.pdb_id}</strong>
                            {draft.params.receptor_name && <span>{draft.params.receptor_name}</span>}
                          </>
                        ) : (
                          <span className="muted">{t("plans.receptorNone")}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="btn-accent-soft btn-sm"
                        disabled={pickingReceptor}
                        onClick={() => void handleOpenReceptorCatalog()}
                      >
                        {t(pickingReceptor ? "plans.pickingReceptor" : "plans.openReceptorCatalog")}
                      </button>
                    </div>
                  ) : (
                    <input
                      id="proto-pdb"
                      className="mono"
                      placeholder="8T69"
                      value={draft.params.pdb_id ?? ""}
                      onChange={(e) =>
                        setDraft((prev) =>
                          prev
                            ? { ...prev, params: { ...prev.params, pdb_id: e.target.value } }
                            : prev,
                        )
                      }
                    />
                  )}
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
                      setDraft((prev) =>
                        prev
                          ? {
                              ...prev,
                              params: { ...prev.params, threshold_kcal: Number(e.target.value) },
                            }
                          : prev,
                      )
                    }
                  />
                </div>
              </>
            )}

            {/* Editable Ligands */}
            <div className="field">
              <span className="field-label">
                {t("plans.varLigands")} <span className="mono dim">({ligands.length}/12)</span>
              </span>
              {ligands.length > 0 && (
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
              )}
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
                      ["photos", t("plans.optPhotos")],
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
                          setDraft((prev) =>
                            prev
                              ? { ...prev, params: { ...prev.params, [key]: !active } }
                              : prev,
                          )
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
                  disabled={!canLaunch}
                  onClick={() =>
                    onRunInChat(compileProtocolPrompt(draft, locale, effectiveCaseMode))
                  }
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
      )}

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
          <textarea
            rows={2}
            value={goal}
            onChange={(event) => setGoal(event.target.value)}
            placeholder={t("plans.goal")}
            aria-label={t("plans.goal")}
            disabled={busy}
          />
          <div className="plan-composer-foot">
            <span className="pill">{t("plans.noWritesYet")}</span>
            <button type="submit" className="btn-accent-soft" disabled={busy || !goal.trim()}>
              {t("plans.propose")}
            </button>
          </div>
        </form>

        {error && (
          <p className="error" role="alert" style={{ margin: 0 }}>
            {error}
          </p>
        )}

        {plan && (
          <article className="plan-card" aria-label={plan.goal}>
            <div className="plan-card-head">
              <div className="plan-card-digest-row">
                <span>
                  <strong>{t("plans.digest")}:</strong>{" "}
                  <code className="digest">{digest}</code>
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
              <p style={{ margin: 0, fontSize: 12 }}>
                {sensitive.length === 0 ? t("plans.readOnly") : t("plans.sensitive")}
              </p>
            </div>

            <ol className="plan-steps">
              {plan.steps.map((step, idx) => {
                const risk = risks.get(step.capability) ?? "read";
                const isSensitive = risk !== "read";
                const args = Object.entries(step.arguments ?? {});
                return (
                  <li key={step.id} className="plan-step">
                    <span className="plan-step-index">{idx + 1}</span>
                    <div className="plan-step-box">
                      <div className="plan-step-head">
                        <strong className="mono" style={{ fontSize: 12 }}>
                          {step.capability}
                        </strong>
                        <span
                          className={`pill ${
                            risk === "read"
                              ? "pill-ok"
                              : risk === "approval_required"
                                ? "pill-danger"
                                : "pill-warn"
                          }`}
                        >
                          {t("plans.risk")}: {risk}
                        </span>
                      </div>
                      {step.rationale && (
                        <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                          {step.rationale}
                        </p>
                      )}
                      {args.length > 0 && (
                        <div className="plan-step-args">
                          {args.map(([k, v]) => (
                            <span key={k} className="arg-chip">
                              {k}={typeof v === "string" ? v : JSON.stringify(v)}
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
                          <span>
                            {t("plans.execute")} ({step.id})
                          </span>
                        </label>
                      )}
                    </div>
                  </li>
                );
              })}
            </ol>

            <div className="plan-card-foot">
              <span className="muted" style={{ fontSize: 11 }}>
                {sensitive.length > 0
                  ? `${approved.length}/${sensitive.length}`
                  : `${plan.steps.length} ${t(plan.steps.length === 1 ? "history.step" : "history.steps")}`}
              </span>
              <button
                type="button"
                className="btn-primary"
                disabled={busy || (sensitive.length > 0 && approved.length === 0)}
                onClick={() => void execute()}
              >
                {sensitive.length === 0 ? t("plans.executeReadOnly") : t("plans.execute")}
              </button>
            </div>
          </article>
        )}

        {/* Collapsible Planner Capabilities Drawer */}
        {catalog.length > 0 && (
          <div>
            <button
              type="button"
              className="btn-ghost btn-sm btn-inline"
              aria-expanded={showCatalog}
              onClick={() => setShowCatalog((v) => !v)}
            >
              <ShieldIcon />
              <span>
                {t("plans.capabilities")} ({catalog.length})
              </span>
              <ChevronIcon open={showCatalog} />
            </button>
            {showCatalog && (
              <div className="catalog-list">
                {catalog.map((entry) => (
                  <div key={entry.name} className="catalog-row">
                    <div>
                      <code className="mono">{entry.name}</code>
                      {entry.description && (
                        <div className="muted" style={{ fontSize: 11, marginTop: 2 }}>
                          {entry.description}
                        </div>
                      )}
                    </div>
                    <span
                      className={`pill ${
                        entry.risk === "read"
                          ? "pill-ok"
                          : entry.risk === "approval_required"
                            ? "pill-danger"
                            : "pill-warn"
                      }`}
                    >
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
