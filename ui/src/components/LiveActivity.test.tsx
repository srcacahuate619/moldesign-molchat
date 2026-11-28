import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActivitySummary, LiveActivityCard } from "./LiveActivity";
import { strings } from "../lib/i18n";

afterEach(cleanup);

const t = (key: keyof ReturnType<typeof strings>) => strings("es")[key];

describe("LiveActivity", () => {
  it("renders live headline, active and completed steps, and invokes onStop", () => {
    const onStop = vi.fn();
    render(
      <ol>
        <LiveActivityCard
          headline="Analizando contactos PLIF…"
          startedAt={Date.now() - 1200}
          onStop={onStop}
          t={t}
          steps={[
            { id: "c1", tool: "list_evaluations", status: "ok", detail: "target_pdb_id: 8T69", duration_ms: 210 },
            { id: "c2", tool: "inspect_interactions", status: "running", detail: "task_id: fa26cc45…" },
          ]}
        />
      </ol>,
    );

    expect(screen.getByText("Analizando contactos PLIF…")).toBeInTheDocument();
    expect(screen.getByText("Listar evaluaciones")).toBeInTheDocument();
    expect(screen.getByText("210 ms")).toBeInTheDocument();
    expect(screen.getByText("Analizar interacciones")).toBeInTheDocument();
    expect(screen.getByText("En curso")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Detener" }));
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("renders collapsible post-turn summary with step count and latency", () => {
    render(
      <ActivitySummary
        latencyMs={4320}
        t={t}
        steps={[
          { id: "c1", tool: "check_receptor_readiness", status: "ok", detail: "pdb_id: 8T69", duration_ms: 820 },
          { id: "c2", tool: "validate_analog_candidates", status: "ok", detail: "4 candidatos", duration_ms: 140 },
        ]}
      />,
    );

    expect(screen.getByText("2 pasos · 4.3 s")).toBeInTheDocument();
    expect(screen.getByText("Auditar receptor")).toBeInTheDocument();
    expect(screen.getByText("4 candidatos")).toBeInTheDocument();
  });

  it("allows collapsing and expanding the live activity card while streaming", () => {
    render(
      <ol>
        <LiveActivityCard
          headline="Analizando…"
          startedAt={Date.now() - 500}
          onStop={() => {}}
          t={t}
          steps={[
            { id: "c1", tool: "compare_poses", status: "running", detail: "poses 1 y 2" },
          ]}
        />
      </ol>,
    );

    const toggle = screen.getByRole("button", { name: /Analizando/ });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Comparar poses")).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Comparar poses")).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Comparar poses")).toBeInTheDocument();
  });
});
