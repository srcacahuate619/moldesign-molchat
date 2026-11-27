import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Locale, StringKey } from "../lib/i18n";
import { ShieldIcon } from "./Icons";

export default function Settings({
  token,
  t,
  locale,
  stt,
  onLocale,
  onRevoke,
}: {
  token: string;
  t: (key: StringKey) => string;
  locale: Locale;
  stt: string;
  onLocale: (locale: Locale) => void;
  onRevoke: () => void;
}) {
  const [pubchem, setPubchem] = useState<{ authorized: boolean; offline: boolean } | null>(null);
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

      {/* Tarjeta 1: Interfaz */}
      <div className="card">
        <p className="card-kicker">{t("settings.interface")}</p>
        <div className="settings-row">
          <div>
            <div style={{ fontWeight: 600, fontSize: 12.5 }}>{t("settings.language")}</div>
            <div className="muted" style={{ fontSize: 11.5 }}>{t("settings.themeSync")}</div>
          </div>
          <div className="segmented" role="group" aria-label={t("settings.language")}>
            <button
              type="button"
              className={locale === "es" ? "active" : ""}
              aria-pressed={locale === "es"}
              onClick={() => onLocale("es")}
            >
              Español
            </button>
            <button
              type="button"
              className={locale === "en" ? "active" : ""}
              aria-pressed={locale === "en"}
              onClick={() => onLocale("en")}
            >
              English
            </button>
          </div>
        </div>
      </div>

      {/* Tarjeta 2: Fronteras de red y datos */}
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
