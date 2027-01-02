import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import VoiceButton from "./VoiceButton";
import { ApiError } from "../lib/api";
import { strings } from "../lib/i18n";

afterEach(cleanup);

const {
  mockSupported,
  mockStart,
  mockStartLive,
  mockToWav,
  mockTranscribe,
  mockStreamStart,
  mockStreamPush,
  mockStreamFinish,
  mockStreamCancel,
} = vi.hoisted(() => ({
  mockSupported: vi.fn(),
  mockStart: vi.fn(),
  mockStartLive: vi.fn(),
  mockToWav: vi.fn(),
  mockTranscribe: vi.fn(),
  mockStreamStart: vi.fn(),
  mockStreamPush: vi.fn(),
  mockStreamFinish: vi.fn(),
  mockStreamCancel: vi.fn(),
}));

vi.mock("../lib/voice", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/voice")>();
  return {
    ...original,
    isVoiceSupported: mockSupported,
    startRecording: mockStart,
    startLiveRecording: mockStartLive,
    toWavMono16: mockToWav,
  };
});

vi.mock("../lib/api", async (importOriginal) => {
  const original = await importOriginal<typeof import("../lib/api")>();
  return {
    ...original,
    api: {
      ...original.api,
      transcribe: mockTranscribe,
      startTranscribeStream: mockStreamStart,
      pushTranscribeChunk: mockStreamPush,
      finishTranscribeStream: mockStreamFinish,
      cancelTranscribeStream: mockStreamCancel,
    },
  };
});

function renderButton(hooks: {
  onTranscript: (text: string) => void;
  onPartialTranscript?: (text: string) => void;
  onRecordingStart?: () => void;
  onRecordingCancel?: () => void;
  onError: (m: string) => void;
}) {
  return render(
    <VoiceButton
      token="test-token"
      lang="es"
      t={(key) => strings("es")[key]}
      disabled={false}
      onTranscript={hooks.onTranscript}
      onPartialTranscript={hooks.onPartialTranscript}
      onRecordingStart={hooks.onRecordingStart}
      onRecordingCancel={hooks.onRecordingCancel}
      onError={hooks.onError}
    />,
  );
}

describe("VoiceButton", () => {
  it("renders nothing when the browser cannot record", () => {
    mockSupported.mockReturnValue(false);
    const { container } = renderButton({ onTranscript: () => {}, onError: () => {} });
    expect(container).toBeEmptyDOMElement();
  });

  it("streams live partial transcripts while recording and finalizes on stop", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockResolvedValue({ session_id: "sid-live-1", lang: "es" });
    const holder: { emit?: (pcm: Int16Array) => void } = {};
    const stopLive = vi.fn().mockResolvedValue(new Int16Array([1, 2]));
    mockStartLive.mockImplementation(async (onChunk: (pcm: Int16Array) => void) => {
      holder.emit = onChunk;
      return { stop: stopLive };
    });
    mockStreamPush.mockResolvedValue({
      text: "Abre MolChat",
      raw_text: "abre molchat",
      committed: "",
      partial: "abre molchat",
      lang: "es",
      done: false,
    });
    mockStreamFinish.mockResolvedValue({
      text: "Abre MolChat y evalúa ibuprofeno",
      lang: "es",
      done: true,
    });
    const onPartial = vi.fn();
    const onTranscript = vi.fn();
    const onStart = vi.fn();
    renderButton({
      onTranscript,
      onPartialTranscript: onPartial,
      onRecordingStart: onStart,
      onError: () => {},
    });

    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"));
    expect(onStart).toHaveBeenCalledTimes(1);

    // Emit audio chunk BEFORE stopping: partial transcript must update live!
    holder.emit?.(new Int16Array([100, -100, 200]));
    await waitFor(() => expect(onPartial).toHaveBeenCalledWith("Abre MolChat"));
    expect(onTranscript).not.toHaveBeenCalled();

    // Stop recording -> final polished transcript delivered
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith("Abre MolChat y evalúa ibuprofeno"));
    expect(stopLive).toHaveBeenCalledTimes(1);
    expect(mockStreamFinish).toHaveBeenCalledTimes(1);
  });

  it("falls back to batch WAV when streaming is unavailable", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockRejectedValue(new Error("no stream"));
    const stop = vi.fn().mockResolvedValue(new Blob(["raw"], { type: "audio/webm" }));
    mockStart.mockResolvedValue({ stop });
    const wav = new Blob(["wav"], { type: "audio/wav" });
    mockToWav.mockResolvedValue(wav);
    mockTranscribe.mockResolvedValue("propiedades de la aspirina");
    const onTranscript = vi.fn();
    renderButton({ onTranscript, onError: () => {} });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onTranscript).toHaveBeenCalledWith(
      "propiedades de la aspirina",
    ));
    expect(mockToWav).toHaveBeenCalledTimes(1);
    expect(mockTranscribe).toHaveBeenCalledWith("test-token", wav, "es");
  });

  it("reports recording failures without crashing", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockRejectedValue(new Error("no stream"));
    mockStart.mockRejectedValue(new Error("sin micrófono"));
    const onError = vi.fn();
    renderButton({ onTranscript: () => {}, onError });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onError).toHaveBeenCalled());
  });

  it("does not fall back to batch recording when server refuses dictation with 403", async () => {
    mockSupported.mockReturnValue(true);
    mockStart.mockClear();
    mockStreamStart.mockRejectedValue(new ApiError(403, "dictado desactivado"));
    const onError = vi.fn();
    renderButton({ onTranscript: () => {}, onError });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(strings("es")["voice.transcribeError"]));
    expect(mockStart).not.toHaveBeenCalled();
  });

  it("reports empty transcription instead of offering an empty message", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockRejectedValue(new Error("no stream"));
    mockStart.mockResolvedValue({ stop: vi.fn().mockResolvedValue(new Blob(["raw"])) });
    mockToWav.mockResolvedValue(new Blob(["wav"]));
    mockTranscribe.mockResolvedValue("");
    const onError = vi.fn();
    const onTranscript = vi.fn();
    renderButton({ onTranscript, onError });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"));
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onError).toHaveBeenCalledWith(strings("es")["voice.noSpeech"]));
    expect(onTranscript).not.toHaveBeenCalled();
  });

  it("stops a recording when the trusted host closes the panel", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockRejectedValue(new Error("no stream"));
    const stop = vi.fn().mockResolvedValue(new Blob(["raw"]));
    mockStart.mockResolvedValue({ stop });
    renderButton({ onTranscript: () => {}, onError: () => {} });
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"));
    fireEvent(window, new MessageEvent("message", {
      source: window.parent, origin: "http://127.0.0.1:3000", data: { type: "molchat-host-hidden" },
    }));
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
  });

  it("stops an active recording immediately when permissionGranted flips to false from Settings", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockRejectedValue(new Error("no stream"));
    const stop = vi.fn().mockResolvedValue(new Blob(["raw"]));
    mockStart.mockResolvedValue({ stop });
    const view = render(
      <VoiceButton
        token="test-token"
        lang="es"
        t={(key) => strings("es")[key]}
        disabled={false}
        permissionGranted={true}
        onTranscript={() => {}}
        onError={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "true"));

    view.rerender(
      <VoiceButton
        token="test-token"
        lang="es"
        t={(key) => strings("es")[key]}
        disabled={false}
        permissionGranted={false}
        onTranscript={() => {}}
        onError={() => {}}
      />,
    );
    await waitFor(() => expect(stop).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button")).toHaveAttribute("data-permission", "prompt");
  });

  it("aborts an in-flight startup when permissionGranted flips to false before getUserMedia resolves", async () => {
    mockSupported.mockReturnValue(true);
    mockStreamStart.mockResolvedValue({ session_id: "sid-race-1", lang: "es" });
    mockStreamCancel.mockResolvedValue(undefined);
    const stopLive = vi.fn().mockResolvedValue(new Int16Array());
    let resolveLive!: (value: { stop: typeof stopLive }) => void;
    mockStartLive.mockImplementation(
      () => new Promise<{ stop: typeof stopLive }>((resolve) => { resolveLive = resolve; }),
    );
    const onError = vi.fn();
    const view = render(
      <VoiceButton
        token="test-token"
        lang="es"
        t={(key) => strings("es")[key]}
        disabled={false}
        permissionGranted={true}
        onTranscript={() => {}}
        onError={onError}
      />,
    );

    // Start recording: stream started, but getUserMedia / AudioWorklet is still pending.
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(mockStartLive).toHaveBeenCalledTimes(1));

    // User revokes microphone permission in Settings BEFORE getUserMedia resolves.
    view.rerender(
      <VoiceButton
        token="test-token"
        lang="es"
        t={(key) => strings("es")[key]}
        disabled={false}
        permissionGranted={false}
        onTranscript={() => {}}
        onError={onError}
      />,
    );

    // Now getUserMedia finally resolves -> must immediately close handle & stay NOT recording.
    resolveLive({ stop: stopLive });
    await waitFor(() => expect(stopLive).toHaveBeenCalledTimes(1));
    expect(mockStreamCancel).toHaveBeenCalledWith("test-token", "sid-race-1");
    expect(screen.getByRole("button")).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByRole("button")).toHaveAttribute("data-permission", "prompt");
    expect(onError).not.toHaveBeenCalled();
  });
});
