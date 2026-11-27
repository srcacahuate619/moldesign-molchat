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
});
