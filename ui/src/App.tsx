import { useCallback, useEffect, useRef, useState } from "react";
import { api, type CatalogEntry, type ProviderSummary, type VoiceSettings } from "./lib/api";
import { strings, type Locale, type StringKey } from "./lib/i18n";
import {
  announceReady,
  isEmbeddedInHost,
  listenForSession,
  notifyHostDisconnected,
  requestHostExecutionMode,
  requestHostReconnect,
  syncHostVoicePermission,
  type ExecutionMode,
} from "./lib/hostSession";
import Chat from "./components/Chat";
import Jobs from "./components/Jobs";
import Plans from "./components/Plans";
import Settings from "./components/Settings";
import Unlock from "./components/Unlock";
import { BotIcon, ChatIcon, HistoryIcon, PlansIcon, ShieldIcon } from "./components/Icons";
import "./styles.css";

const SESSION_KEY = "molchat.session";
const LOCALE_KEY = "molchat.locale";

type Tab = "chat" | "plans" | "jobs" | "settings";

export default function App() {
  const [token, setToken] = useState<string | null>(() =>
    sessionStorage.getItem(SESSION_KEY),
  );
  const [unlockFailed, setUnlockFailed] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [catalog, setCatalog] = useState<CatalogEntry[]>([]);
  const [providerSummary, setProviderSummary] = useState<ProviderSummary | null>(null);
  const [stt, setStt] = useState("none");
  const [voice, setVoice] = useState<VoiceSettings | null>(null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [openConversation, setOpenConversation] = useState<{ id: string; seq: number } | null>(null);
  const [queuedPrompt, setQueuedPrompt] = useState<{ text: string; seq: number } | null>(null);
  const [locale, setLocale] = useState<Locale>(() =>
    localStorage.getItem(LOCALE_KEY) === "en" ? "en" : "es",
  );
  const [tab, setTab] = useState<Tab>("chat");
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [executionMode, setExecutionMode] = useState<ExecutionMode>("assisted");

  const handleRequestExecutionMode = useCallback((nextMode: ExecutionMode) => {
    if (isEmbeddedInHost()) {
      // DEC-03: host owns execution mode authority; iframe only requests changes.
      requestHostExecutionMode(nextMode);
      return;
    }
    setExecutionMode(nextMode);
  }, []);

  const handleRequestVoiceEnabled = useCallback(
    async (enabled: boolean) => {
      if (!token) return;
      const updated = await api.setVoiceSettings(token, enabled);
      await syncHostVoicePermission(Boolean(updated.enabled && updated.available));
      setVoice(updated);
    },
    [token],
  );

  useEffect(() => {
    document.documentElement.lang = locale;
  }, [locale]);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const t = useCallback((key: StringKey) => strings(locale)[key], [locale]);

  const refreshProvider = useCallback(async (candidate: string) => {
    try {
      setProviderSummary(await api.providerSummary(candidate));
    } catch {
      // Optional metadata: keep the shell functional even if summary is absent.
    }
  }, []);

  const connectedTokenRef = useRef<string | null>(sessionStorage.getItem(SESSION_KEY));

  const connect = useCallback(async (candidate: string) => {
    try {
      setCatalog(await api.catalog(candidate)); // validates the session, nothing else
      const info = await api.version();
      setStt(typeof info.stt === "string" ? info.stt : "none");
      // Until the settings answer, the microphone stays hidden: shown once supported is known.
      if (typeof api.getVoiceSettings === "function") {
        void api
          .getVoiceSettings(candidate)
          .then((next) => {
            setVoice(next);
            void syncHostVoicePermission(Boolean(next.enabled && next.available));
          })
          .catch(() => {
            setVoice(null);
            void syncHostVoicePermission(false);
          });
      }
      void refreshProvider(candidate);
      sessionStorage.setItem(SESSION_KEY, candidate);
      connectedTokenRef.current = candidate;
      setUnlockFailed(false);
      setReconnecting(false);
      setToken(candidate);
    } catch {
      setReconnecting(false);
      setUnlockFailed(true);
    }
  }, [refreshProvider]);

  const disconnect = useCallback(async () => {
    if (token) {
      try {
        await api.revoke(token);
      } catch {
        // Session ends locally even if the revoke call fails.
      }
    }
    sessionStorage.removeItem(SESSION_KEY);
    connectedTokenRef.current = null;
    setToken(null);
    setProviderSummary(null);
    setVoice(null);
    void syncHostVoicePermission(false);
    setReconnecting(false);
    setTab("chat");
    notifyHostDisconnected();
  }, [token]);

  const sessionInvalid = useCallback(() => {
    sessionStorage.removeItem(SESSION_KEY);
    connectedTokenRef.current = null;
    setToken(null);
  }, []);

  useEffect(() => {
    const unlisten = listenForSession((candidate, hostLocale, hostTheme, hostExecutionMode) => {
      if (hostTheme) setTheme(hostTheme);
      if (hostExecutionMode) setExecutionMode(hostExecutionMode);
      if (hostLocale) {
        localStorage.setItem(LOCALE_KEY, hostLocale);
        setLocale(hostLocale);
      }
      // If MolDesign only pushed a theme/locale/mode change for the same active session,
      // apply it immediately without resetting or re-fetching the session.
      if (candidate && candidate === connectedTokenRef.current) return;
      void connect(candidate);
    });
    announceReady();
    return unlisten;
  }, [connect]);

  if (!token) {
    const embedded = isEmbeddedInHost();
    return (
      <Unlock
        t={t}
        failed={unlockFailed}
        embedded={embedded}
        reconnecting={reconnecting}
        onConnect={(v) => void connect(v)}
        onReconnect={
          embedded
            ? () => {
                setReconnecting(true);
                setUnlockFailed(false);
                requestHostReconnect();
              }
            : undefined
        }
      />
    );
  }

  const activeEngine = providerSummary?.active ?? null;
  const engineDotColor = !activeEngine
    ? "var(--dim)"
    : activeEngine.remote
      ? "var(--warn)"
      : "var(--ok)";
  const engineLabel = !activeEngine
    ? t("header.deterministic")
    : activeEngine.remote
      ? `${activeEngine.name.split(" ")[0]}${activeEngine.model ? ` · ${activeEngine.model}` : ` · ${t("header.remote")}`}`
      : `${t("header.local")} · ${activeEngine.model || activeEngine.name}`;

  return (
    <div className="app">
      <header className="app-header">
        <div className="app-header-top">
          <h1 className="app-brand">
            <span className="brand-mark">
              <BotIcon size={17} />
            </span>
            <span>{t("app.title")}</span>
          </h1>
          <span className="engine-pill" title={engineLabel}>
            <span className="status-dot" style={{ background: engineDotColor }} aria-hidden="true" />
            <span>{engineLabel}</span>
          </span>
        </div>

        <nav aria-label={t("app.title")}>
          <button
            type="button"
            className={tab === "chat" ? "active" : ""}
            aria-current={tab === "chat" ? "page" : undefined}
            onClick={() => setTab("chat")}
          >
            <ChatIcon />
            <span>{t("nav.chat")}</span>
          </button>
          <button
            type="button"
            className={tab === "plans" ? "active" : ""}
            aria-current={tab === "plans" ? "page" : undefined}
            onClick={() => setTab("plans")}
          >
            <PlansIcon />
            <span>{t("nav.plans")}</span>
          </button>
          <button
            type="button"
            className={tab === "jobs" ? "active" : ""}
            aria-current={tab === "jobs" ? "page" : undefined}
            onClick={() => setTab("jobs")}
          >
            <HistoryIcon />
            <span>{t("nav.jobs")}</span>
          </button>
          <button
            type="button"
            className={tab === "settings" ? "active" : ""}
            aria-current={tab === "settings" ? "page" : undefined}
            onClick={() => setTab("settings")}
          >
            <ShieldIcon />
            <span>{t("nav.settings")}</span>
          </button>
        </nav>
      </header>

      {/* Keep Chat mounted across tab switches so live streams, messages, notebooks, and proposals never vanish */}
      <div className="tab-pane" hidden={tab !== "chat"}>
        <Chat
          token={token}
          lang={locale}
          t={t}
          executionMode={executionMode}
          onRequestExecutionMode={handleRequestExecutionMode}
          voiceAvailable={voice?.available ?? false}
          voiceSupported={voice ? (voice.supported ?? voice.reason === null) : false}
          voiceEnabled={voice?.enabled ?? false}
          voiceStt={voice?.stt ?? stt}
          onRequestVoiceEnabled={handleRequestVoiceEnabled}
          openConversation={openConversation}
          queuedPrompt={queuedPrompt}
          onSessionInvalid={sessionInvalid}
        />
      </div>
      {tab === "plans" && (
        <Plans
          token={token}
          catalog={catalog}
          locale={locale}
          t={t}
          onSessionInvalid={sessionInvalid}
          onRunInChat={(text) => {
            setQueuedPrompt((prev) => ({ text, seq: (prev?.seq ?? 0) + 1 }));
            setTab("chat");
          }}
          onExecuted={(id) => {
            setFocusId(id);
            setTab("jobs");
          }}
        />
      )}
      {tab === "jobs" && (
        <Jobs
          token={token}
          t={t}
          locale={locale}
          focusId={focusId}
          onOpenConversation={(id) => {
            setOpenConversation((prev) => ({ id, seq: (prev?.seq ?? 0) + 1 }));
            setTab("chat");
          }}
          onSessionInvalid={sessionInvalid}
        />
      )}
      {tab === "settings" && (
        <Settings
          token={token}
          t={t}
          stt={stt}
          executionMode={executionMode}
          onRequestExecutionMode={handleRequestExecutionMode}
          voice={voice}
          onRequestVoiceEnabled={handleRequestVoiceEnabled}
          onRevoke={() => void disconnect()}
        />
      )}
    </div>
  );
}
