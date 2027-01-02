import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import Settings from "./Settings";
import { strings } from "../lib/i18n";

afterEach(cleanup);

vi.mock("../lib/api", () => ({ api: {
  pubchemPermission: vi.fn().mockResolvedValue({ authorized: false, offline: false }),
  setPubchemPermission: vi.fn().mockResolvedValue({ authorized: true, offline: false }),
  networkPermission: vi.fn().mockResolvedValue({ authorized: false, offline: false }),
  setNetworkPermission: vi.fn().mockResolvedValue({ authorized: true, offline: false }),
} }));

function renderSettings(stt: string) {
  return render(
    <Settings
      token="test-token"
      t={(key) => strings("es")[key]}
      stt={stt}
      onRevoke={() => {}}
    />,
  );
}

describe("Settings STT declaration", () => {
  it("requires an explicit click to authorize PubChem", async () => {
    const { api } = await import("../lib/api");
    renderSettings("none");
    const button = await screen.findByRole("button", { name: "Autorizar búsquedas en PubChem" });
    expect(api.setPubchemPermission).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(api.setPubchemPermission).toHaveBeenCalledWith("test-token", true));
    expect(await screen.findByRole("button", { name: "Retirar autorización de PubChem" })).toBeInTheDocument();
  });

  it("requires an explicit click to authorize ChEMBL and RCSB PDB", async () => {
    const { api } = await import("../lib/api");
    renderSettings("none");
    const chemblBtn = await screen.findByRole("button", { name: "Autorizar búsquedas en ChEMBL" });
    const rcsbBtn = await screen.findByRole("button", { name: "Autorizar consultas a RCSB PDB" });
    fireEvent.click(chemblBtn);
    await waitFor(() => expect(api.setNetworkPermission).toHaveBeenCalledWith("test-token", "chembl", true));
    expect(await screen.findByRole("button", { name: "Retirar autorización de ChEMBL" })).toBeInTheDocument();
    fireEvent.click(rcsbBtn);
    await waitFor(() => expect(api.setNetworkPermission).toHaveBeenCalledWith("test-token", "rcsb-datos", true));
    expect(await screen.findByRole("button", { name: "Retirar autorización de RCSB PDB" })).toBeInTheDocument();
  });
  it("warns loudly when transcription is cloud", () => {
    renderSettings("cloud");
    expect(screen.getByRole("alert")).toHaveTextContent(/NUBE.*sale de este equipo/);
  });

  it("declares local without alarm", () => {
    renderSettings("local");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText(/no sale de este equipo/)).toBeInTheDocument();
  });

  it("declares absence honestly", () => {
    renderSettings("none");
    expect(screen.getByText(/Sin transcripción disponible/)).toBeInTheDocument();
  });

  it("switches dictation off and on only through the application, and says what off means", async () => {
    const onRequestVoiceEnabled = vi.fn().mockResolvedValue(undefined);
    const view = render(
      <Settings
        token="test-token"
        t={(key) => strings("es")[key]}
        stt="local"
        voice={{ enabled: true, available: true, reason: null, stt: "local" }}
        onRequestVoiceEnabled={onRequestVoiceEnabled}
        onRevoke={() => {}}
      />,
    );
    const toggle = screen.getByRole("switch", { name: "Micrófono para dictar" });
    expect(toggle).toHaveAttribute("aria-checked", "true");
    expect(toggle.closest(".settings-row")).toHaveTextContent("Permitido");
    expect(onRequestVoiceEnabled).not.toHaveBeenCalled();
    fireEvent.click(toggle);
    await waitFor(() => expect(onRequestVoiceEnabled).toHaveBeenCalledWith(false));

    view.rerender(
      <Settings
        token="test-token"
        t={(key) => strings("es")[key]}
        stt="local"
        voice={{ enabled: false, available: false, reason: null, stt: "local" }}
        onRequestVoiceEnabled={onRequestVoiceEnabled}
        onRevoke={() => {}}
      />,
    );
    const toggleAfter = screen.getByRole("switch", { name: "Micrófono para dictar" });
    expect(toggleAfter).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/el servidor rechaza cualquier audio/)).toBeInTheDocument();
    expect(toggleAfter.closest(".settings-row")).toHaveTextContent("Bloqueado");
    fireEvent.click(toggleAfter);
    await waitFor(() => expect(onRequestVoiceEnabled).toHaveBeenCalledWith(true));
  });

  it("tells when MolDesign did not grant dictation to the session", () => {
    render(
      <Settings
        token="test-token"
        t={(key) => strings("es")[key]}
        stt="local"
        voice={{ enabled: true, available: false, reason: "permiso", stt: "local" }}
        onRequestVoiceEnabled={vi.fn()}
        onRevoke={() => {}}
      />,
    );
    expect(screen.getByText(/MolDesign no concedió el dictado a esta sesión/)).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Micrófono para dictar" })).toBeDisabled();
  });

  it("tells when no local transcription engine is available instead of claiming the mic appears", () => {
    render(
      <Settings
        token="test-token"
        t={(key) => strings("es")[key]}
        stt="none"
        voice={{ enabled: true, available: false, reason: "motor", stt: "none" }}
        onRequestVoiceEnabled={vi.fn()}
        onRevoke={() => {}}
      />,
    );
    expect(screen.getByText(/No hay motor de transcripción local disponible/)).toBeInTheDocument();
    expect(screen.queryByText(/graba de inmediato/)).not.toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Micrófono para dictar" })).toBeDisabled();
  });

  it("offers no switch before the settings are known, and reports when the server refuses", async () => {
    renderSettings("local");
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();

    const onRequestVoiceEnabled = vi.fn().mockRejectedValue(new Error("503"));
    render(
      <Settings
        token="test-token"
        t={(key) => strings("es")[key]}
        stt="local"
        voice={{ enabled: true, available: true, reason: null, stt: "local" }}
        onRequestVoiceEnabled={onRequestVoiceEnabled}
        onRevoke={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("switch", { name: "Micrófono para dictar" }));
    await screen.findByText("No se pudo cambiar el ajuste de dictado.");
  });
});
