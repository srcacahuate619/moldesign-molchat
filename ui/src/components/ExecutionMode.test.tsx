import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { strings, type StringKey } from "../lib/i18n";
import Chat from "./Chat";
import Settings from "./Settings";

const dict = strings("es");
const t = (key: StringKey) => dict[key];

vi.mock("../lib/api", async () => {
  const real = await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return {
    ...real,
    api: {
      ...real.api,
      pubchemPermission: vi.fn(async () => ({ authorized: false, offline: false })),
      networkPermission: vi.fn(async () => ({ authorized: false, offline: false })),
      setPubchemPermission: vi.fn(async () => ({ authorized: true, offline: false })),
      setNetworkPermission: vi.fn(async () => ({ authorized: true, offline: false })),
    },
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("DEC-03: selector de permisos de ejecución en Chat y Ajustes", () => {
  it("muestra el popover con 3 niveles (Pedir revisión, Asistido y Turbo) y solicita cambio de modo", () => {
    const onRequest = vi.fn();
    render(
      <Chat
        token="test-tok"
        lang="es"
        t={t}
        executionMode="review"
        onRequestExecutionMode={onRequest}
        onSessionInvalid={() => {}}
      />,
    );
    const trigger = screen.getByTestId("molchat-mode-trigger");
    expect(trigger.className).toContain("mode-notch");
    expect(trigger.textContent).toContain("Pedir revisión");
    expect(screen.queryByTestId("molchat-mode-popover")).toBeNull();
    fireEvent.click(trigger);
    const popover = screen.getByTestId("molchat-mode-popover");
    expect(popover.textContent).toContain("Cada acción, propuesta y plan requiere aprobación manual.");
    expect(popover.textContent).toContain("Asistido");
    expect(popover.textContent).toContain("pide permiso en planes, descargas externas y trabajos masivos");
    expect(popover.textContent).toContain("Nunca omite permisos de red externa");

    // Clicking the notch again toggles it closed cleanly.
    fireEvent.click(trigger);
    expect(screen.queryByTestId("molchat-mode-popover")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Asistido/i }));
    expect(onRequest).toHaveBeenCalledWith("assisted");
    expect(screen.queryByTestId("molchat-mode-popover")).toBeNull();

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole("menuitemradio", { name: /Turbo/i }));
    expect(onRequest).toHaveBeenCalledWith("turbo");
  });

  it("refleja el modo de ejecución en Ajustes y permite cambiar entre Pedir revisión, Asistido y Turbo", () => {
    const onRequest = vi.fn();
    render(
      <Settings
        token="test-tok"
        t={t}
        stt="none"
        executionMode="assisted"
        onRequestExecutionMode={onRequest}
        onRevoke={() => {}}
      />,
    );
    const select = screen.getByTestId("settings-execution-mode-select") as HTMLSelectElement;
    expect(select.value).toBe("assisted");
    fireEvent.change(select, { target: { value: "turbo" } });
    expect(onRequest).toHaveBeenCalledWith("turbo");
    fireEvent.change(select, { target: { value: "review" } });
    expect(onRequest).toHaveBeenCalledWith("review");
  });
});
