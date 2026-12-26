import { useState } from "react";
import type { StringKey } from "../lib/i18n";
import { BotIcon } from "./Icons";

export default function Unlock({
  t,
  failed,
  embedded = false,
  reconnecting = false,
  onConnect,
  onReconnect,
}: {
  t: (key: StringKey) => string;
  failed: boolean;
  embedded?: boolean;
  reconnecting?: boolean;
  onConnect: (token: string) => void;
  onReconnect?: () => void;
}) {
  const [value, setValue] = useState("");
  return (
    <div className="unlock-wrap">
      <main className="unlock">
        <span className="empty-icon">
          <BotIcon size={24} />
        </span>
        <h1>{t("app.title")}</h1>
        <p className="muted">{t("app.subtitle")}</p>
        {embedded && onReconnect ? (
          <>
            <h2>{t("unlock.disconnectedTitle")}</h2>
            <p className="muted">{t("unlock.disconnectedHelp")}</p>
            <button
              type="button"
              className="btn-primary"
              disabled={reconnecting}
              onClick={onReconnect}
            >
              {reconnecting ? t("unlock.reconnecting") : t("unlock.reconnect")}
            </button>
            {failed && (
              <p role="alert" className="error">
                {t("unlock.error")}
              </p>
            )}
          </>
        ) : (
          <>
            <h2>{t("unlock.title")}</h2>
            <p className="muted">{t("unlock.help")}</p>
            <form
              onSubmit={(event) => {
                event.preventDefault();
                if (value.trim()) onConnect(value.trim());
              }}
            >
              <label>
                <span className="visually-hidden">{t("unlock.title")}</span>
                <input
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder={t("unlock.placeholder")}
                  value={value}
                  onChange={(event) => setValue(event.target.value)}
                />
              </label>
              <button type="submit" className="btn-primary" disabled={!value.trim()}>
                {t("unlock.button")}
              </button>
            </form>
            {failed && (
              <p role="alert" className="error">
                {t("unlock.error")}
              </p>
            )}
          </>
        )}
      </main>
    </div>
  );
}
