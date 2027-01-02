import { useEffect, useState } from "react";
import { api, type VoiceSettings } from "../lib/api";
import type { ExecutionMode } from "../lib/hostSession";
import type { StringKey } from "../lib/i18n";
import { ShieldIcon } from "./Icons";

export default function Settings({
  token,
  t,
  stt,
  executionMode = "review",
  onRequestExecutionMode,
  voice,
  onRequestVoiceEnabled,
  onRevoke,
}: {
  token: string;
  t: (key: StringKey) => string;
  stt: string;
  executionMode?: ExecutionMode;
  onRequestExecutionMode?: (mode: ExecutionMode) => void;
  /** Dictation settings as the application last read them; absent while unknown. */
  voice?: VoiceSettings | null;
  /** Asks to switch dictation on or off. Rejects when the server refuses. */
  onRequestVoiceEnabled?: (enabled: boolean) => Promise<void>;
  onRevoke: () => void;
}) {
  const [pubchem, setPubchem] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [voiceError, setVoiceError] = useState(false);
  const [voiceBusy, setVoiceBusy] = useState(false);

  const changeVoice = (enabled: boolean) => {
    if (!onRequestVoiceEnabled || voiceBusy) return;
    setVoiceBusy(true);
    setVoiceError(false);
    onRequestVoiceEnabled(enabled)
      .catch(() => setVoiceError(true))
      .finally(() => setVoiceBusy(false));
  };
  const [chembl, setChembl] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [rcsb, setRcsb] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [rcsbSearch, setRcsbSearch] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [rcsbFiles, setRcsbFiles] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [alphafold, setAlphafold] = useState<{ authorized: boolean; offline: boolean } | null>(null);
  const [permissionError, setPermissionError] = useState(false);

  useEffect(() => {
    let active = true;
    void api
      .pubchemPermission(token)
      .then((value) => {
        if (active) setPubchem(value);
      })
      .catch(() => {
        if (active) setPermissionError(true);
      });
    if (typeof api.networkPermission === "function") {
      void api.networkPermission(token, "chembl").then((v) => active && setChembl(v)).catch(() => {});
      void api.networkPermission(token, "rcsb-datos").then((v) => active && setRcsb(v)).catch(() => {});
      void api.networkPermission(token, "rcsb").then((v) => active && setRcsbSearch(v)).catch(() => {});
      void api.networkPermission(token, "rcsb-archivos").then((v) => active && setRcsbFiles(v)).catch(() => {});
      void api.networkPermission(token, "alphafold").then((v) => active && setAlphafold(v)).catch(() => {});
    }
    return () => {
      active = false;
    };
  }, [token]);

  const sttNote =
    stt === "platform"
      ? t("settings.sttPlatform")
      : stt === "cloud"
        ? t("settings.sttCloud")
        : stt === "local"
          ? t("settings.sttLocal")
          : t("settings.sttNone");

  const sttBadge =
    stt === "platform"
      ? { text: t("settings.voicePlatformBadge"), tone: "pill-ok" }
      : stt === "cloud"
        ? { text: t("settings.voiceCloudBadge"), tone: "pill-danger" }
        : stt === "local"
          ? { text: t("settings.voiceLocalBadge"), tone: "pill-ok" }
          : { text: t("settings.voiceNoneBadge"), tone: "" };

  return (
    <section className="settings" aria-label={t("nav.settings")}>
      <h2 className="visually-hidden">{t("nav.settings")}</h2>

      {/* Tarjeta 0 (DEC-03): Permisos de ejecución estilo Antigravity */}
      <div className="card" data-testid="settings-permissions-card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div>
          <p className="card-kicker" style={{ marginBottom: 2 }}>{t("permissions.title")}</p>
          <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("permissions.subtitle")}</p>
        </div>
        <div className={`boundary-box ${executionMode === "turbo" ? "warn" : ""}`}>
          <div className="settings-row" style={{ gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <strong style={{ fontSize: 12.5 }}>{t("permissions.actionsLabel")}</strong>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 11.5 }}>
                {executionMode === "turbo"
                  ? t("permissions.turboDesc")
                  : executionMode === "assisted"
                    ? t("permissions.assistedDesc")
                    : t("permissions.reviewDesc")}
              </p>
            </div>
            <select
              aria-label={t("permissions.actionsLabel")}
              data-testid="settings-execution-mode-select"
              className="mode-select"
              value={executionMode}
              onChange={(event) => {
                const raw = event.target.value;
                const next: ExecutionMode = raw === "turbo" ? "turbo" : raw === "assisted" ? "assisted" : "review";
                onRequestExecutionMode?.(next);
              }}
            >
              <option value="review">{t("permissions.reviewTitle")}</option>
              <option value="assisted">{`${t("permissions.assistedTitle")} (${t("permissions.assistedBadge")})`}</option>
              <option value="turbo">{`${t("permissions.turboTitle")} (${t("permissions.turboFromSettings")})`}</option>
            </select>
          </div>
          <p className="muted" style={{ margin: "4px 0 0", fontSize: 11 }}>{t("permissions.safetyNote")}</p>
        </div>
      </div>

      {/* Tarjeta 1: Fronteras de red y datos */}
      <div className="card" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div>
          <p className="card-kicker" style={{ marginBottom: 2 }}>{t("settings.networkTitle")}</p>
          <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.consentsNote")}</p>
        </div>

        {/* PubChem */}
        <div className={`boundary-box ${pubchem?.authorized ? "warn" : ""}`}>
          <div className="settings-row">
            <div>
              <strong style={{ fontSize: 12.5 }}>PubChem</strong>
              <div className="mono dim" style={{ fontSize: 10.5 }}>pubchem.ncbi.nlm.nih.gov</div>
            </div>
            {pubchem && (
              <span
                className={`pill ${
                  pubchem.offline ? "pill-warn" : pubchem.authorized ? "pill-warn" : ""
                }`}
              >
                {t(
                  pubchem.offline
                    ? "settings.statusOffline"
                    : pubchem.authorized
                      ? "settings.statusAllowed"
                      : "settings.statusBlocked",
                )}
              </span>
            )}
          </div>
          <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.pubchemNote")}</p>
          {pubchem && (
            <>
              <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
                {t(
                  pubchem.offline
                    ? "settings.pubchemOffline"
                    : pubchem.authorized
                      ? "settings.pubchemAllowed"
                      : "settings.pubchemDenied",
                )}
              </p>
              <button
                type="button"
                className={pubchem.authorized ? "btn-ghost" : "btn-primary"}
                onClick={() => {
                  void api
                    .setPubchemPermission(token, !pubchem.authorized)
                    .then((value) => {
                      setPubchem(value);
                      setPermissionError(false);
                    })
                    .catch(() => setPermissionError(true));
                }}
              >
                {t(pubchem.authorized ? "settings.pubchemRevoke" : "settings.pubchemAllow")}
              </button>
            </>
          )}
          {permissionError && (
            <p role="alert" className="error" style={{ margin: 0, fontSize: 11.5 }}>
              {t("settings.pubchemError")}
            </p>
          )}
        </div>

        {/* ChEMBL */}
        {chembl && (
          <div className={`boundary-box ${chembl.authorized ? "warn" : ""}`}>
            <div className="settings-row">
              <div>
                <strong style={{ fontSize: 12.5 }}>ChEMBL</strong>
                <div className="mono dim" style={{ fontSize: 10.5 }}>www.ebi.ac.uk</div>
              </div>
              <span className={`pill ${chembl.offline ? "pill-warn" : chembl.authorized ? "pill-warn" : ""}`}>
                {t(chembl.offline ? "settings.statusOffline" : chembl.authorized ? "settings.statusAllowed" : "settings.statusBlocked")}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.chemblNote")}</p>
            <button
              type="button"
              className={chembl.authorized ? "btn-ghost" : "btn-primary"}
              onClick={() => {
                void api
                  .setNetworkPermission(token, "chembl", !chembl.authorized)
                  .then((value) => setChembl(value))
                  .catch(() => setPermissionError(true));
              }}
            >
              {t(chembl.authorized ? "settings.chemblRevoke" : "settings.chemblAllow")}
            </button>
          </div>
        )}

        {/* RCSB PDB */}
        {rcsb && (
          <div className={`boundary-box ${rcsb.authorized ? "warn" : ""}`}>
            <div className="settings-row">
              <div>
                <strong style={{ fontSize: 12.5 }}>RCSB PDB</strong>
                <div className="mono dim" style={{ fontSize: 10.5 }}>data.rcsb.org</div>
              </div>
              <span className={`pill ${rcsb.offline ? "pill-warn" : rcsb.authorized ? "pill-warn" : ""}`}>
                {t(rcsb.offline ? "settings.statusOffline" : rcsb.authorized ? "settings.statusAllowed" : "settings.statusBlocked")}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.rcsbNote")}</p>
            <button
              type="button"
              className={rcsb.authorized ? "btn-ghost" : "btn-primary"}
              onClick={() => {
                void api
                  .setNetworkPermission(token, "rcsb-datos", !rcsb.authorized)
                  .then((value) => setRcsb(value))
                  .catch(() => setPermissionError(true));
              }}
            >
              {t(rcsb.authorized ? "settings.rcsbRevoke" : "settings.rcsbAllow")}
            </button>
          </div>
        )}

        {/* RCSB Búsqueda */}
        {rcsbSearch && (
          <div className={`boundary-box ${rcsbSearch.authorized ? "warn" : ""}`}>
            <div className="settings-row">
              <div>
                <strong style={{ fontSize: 12.5 }}>RCSB PDB (Search)</strong>
                <div className="mono dim" style={{ fontSize: 10.5 }}>search.rcsb.org</div>
              </div>
              <span className={`pill ${rcsbSearch.offline ? "pill-warn" : rcsbSearch.authorized ? "pill-warn" : ""}`}>
                {t(rcsbSearch.offline ? "settings.statusOffline" : rcsbSearch.authorized ? "settings.statusAllowed" : "settings.statusBlocked")}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.rcsbSearchNote")}</p>
            <button
              type="button"
              className={rcsbSearch.authorized ? "btn-ghost" : "btn-primary"}
              onClick={() => {
                void api
                  .setNetworkPermission(token, "rcsb", !rcsbSearch.authorized)
                  .then((value) => setRcsbSearch(value))
                  .catch(() => setPermissionError(true));
              }}
            >
              {t(rcsbSearch.authorized ? "settings.rcsbSearchRevoke" : "settings.rcsbSearchAllow")}
            </button>
          </div>
        )}

        {/* RCSB Archivos */}
        {rcsbFiles && (
          <div className={`boundary-box ${rcsbFiles.authorized ? "warn" : ""}`}>
            <div className="settings-row">
              <div>
                <strong style={{ fontSize: 12.5 }}>RCSB PDB (Files)</strong>
                <div className="mono dim" style={{ fontSize: 10.5 }}>files.rcsb.org</div>
              </div>
              <span className={`pill ${rcsbFiles.offline ? "pill-warn" : rcsbFiles.authorized ? "pill-warn" : ""}`}>
                {t(rcsbFiles.offline ? "settings.statusOffline" : rcsbFiles.authorized ? "settings.statusAllowed" : "settings.statusBlocked")}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.rcsbFilesNote")}</p>
            <button
              type="button"
              className={rcsbFiles.authorized ? "btn-ghost" : "btn-primary"}
              onClick={() => {
                void api
                  .setNetworkPermission(token, "rcsb-archivos", !rcsbFiles.authorized)
                  .then((value) => setRcsbFiles(value))
                  .catch(() => setPermissionError(true));
              }}
            >
              {t(rcsbFiles.authorized ? "settings.rcsbFilesRevoke" : "settings.rcsbFilesAllow")}
            </button>
          </div>
        )}

        {/* AlphaFold DB */}
        {alphafold && (
          <div className={`boundary-box ${alphafold.authorized ? "warn" : ""}`}>
            <div className="settings-row">
              <div>
                <strong style={{ fontSize: 12.5 }}>AlphaFold DB</strong>
                <div className="mono dim" style={{ fontSize: 10.5 }}>alphafold.ebi.ac.uk</div>
              </div>
              <span className={`pill ${alphafold.offline ? "pill-warn" : alphafold.authorized ? "pill-warn" : ""}`}>
                {t(alphafold.offline ? "settings.statusOffline" : alphafold.authorized ? "settings.statusAllowed" : "settings.statusBlocked")}
              </span>
            </div>
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>{t("settings.alphafoldNote")}</p>
            <button
              type="button"
              className={alphafold.authorized ? "btn-ghost" : "btn-primary"}
              onClick={() => {
                void api
                  .setNetworkPermission(token, "alphafold", !alphafold.authorized)
                  .then((value) => setAlphafold(value))
                  .catch(() => setPermissionError(true));
              }}
            >
              {t(alphafold.authorized ? "settings.alphafoldRevoke" : "settings.alphafoldAllow")}
            </button>
          </div>
        )}

        {/* Transcripción de voz */}
        <div className={`boundary-box ${stt === "cloud" ? "danger" : ""}`}>
          <div className="settings-row">
            <strong style={{ fontSize: 12.5 }}>{t("settings.stt")}</strong>
            <span className={`pill ${sttBadge.tone}`}>{sttBadge.text}</span>
          </div>
          {stt === "cloud" ? (
            <p role="alert" className="error" style={{ margin: 0, fontSize: 11.5 }}>
              {sttNote}
            </p>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 11.5 }}>
              {sttNote}
            </p>
          )}
          <div className="settings-row" style={{ marginTop: 8 }}>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <strong style={{ fontSize: 12.5 }}>{t("settings.voiceDictation")}</strong>
                {voice && voice.reason === null && (
                  <span className={`pill ${voice.enabled ? "pill-ok" : "pill-warn"}`}>
                    {voice.enabled ? t("settings.voiceAllowedBadge") : t("settings.voiceBlockedBadge")}
                  </span>
                )}
              </div>
              <p className="muted" style={{ margin: "2px 0 0", fontSize: 11.5 }}>
                {voice?.enabled === false
                  ? t("settings.voiceOffNote")
                  : voice && !voice.available && voice.reason === "motor"
                    ? t("settings.voiceNoMotor")
                    : t("settings.voiceOnNote")}
              </p>
              {voice?.enabled !== false && voice && !voice.available && voice.reason === "permiso" && (
                <p className="muted" style={{ margin: "2px 0 0", fontSize: 11.5 }}>
                  {t("settings.voiceNoPermission")}
                </p>
              )}
            </div>
            {onRequestVoiceEnabled && voice && (
              <button
                type="button"
                role="switch"
                aria-checked={voice.enabled}
                aria-label={t("settings.voiceDictation")}
                data-testid="settings-voice-switch"
                disabled={voiceBusy || voice.reason !== null}
                className={voice.enabled ? "btn-ghost" : "btn-primary"}
                onClick={() => changeVoice(!voice.enabled)}
              >
                {voice.enabled ? t("settings.voiceDisable") : t("settings.voiceEnable")}
              </button>
            )}
          </div>
          {voiceError && (
            <p role="alert" className="error" style={{ margin: 0, fontSize: 11.5 }}>
              {t("settings.voiceError")}
            </p>
          )}
        </div>

        {/* Garantía de cálculo local */}
        <div className="guarantee-box">
          <ShieldIcon />
          <div>
            <strong>{t("settings.data")}:</strong> {t("settings.dataNote")}
          </div>
        </div>
      </div>

      {/* Tarjeta 3: Sesión */}
      <div className="card card-danger" style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        <div className="settings-row">
          <strong style={{ fontSize: 12.5 }}>{t("settings.session")}</strong>
          <span className="mono dim" style={{ fontSize: 10.5 }}>{t("settings.sessionActive")}</span>
        </div>
        <button type="button" className="btn-danger" onClick={onRevoke}>
          {t("settings.revoke")}
        </button>
      </div>
    </section>
  );
}
