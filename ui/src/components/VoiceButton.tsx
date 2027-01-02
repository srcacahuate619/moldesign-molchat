import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../lib/api";
import type { StringKey } from "../lib/i18n";
import {
  concatInt16,
  isVoiceSupported,
  startLiveRecording,
  startRecording,
  toWavMono16,
  type LiveRecording,
  type Recording,
} from "../lib/voice";
import { MicIcon, StopIcon } from "./Icons";
import { isTrustedHostOrigin } from "../lib/hostSession";

interface StreamSession {
  mode: "stream";
  sessionId: string;
  live: LiveRecording;
  pending: Int16Array[];
  inFlight: Promise<void> | null;
  lastText: string;
}

interface BatchSession {
  mode: "batch";
  recording: Recording;
}

type ActiveSession = StreamSession | BatchSession;

export default function VoiceButton({
  token,
  lang,
  conversationId,
  t,
  disabled,
  permissionGranted = true,
  onRequestPermission,
  onTranscript,
  onPartialTranscript,
  onRecordingStart,
  onRecordingCancel,
  onError,
  resetSignal,
  startSignal,
}: {
  token: string;
  lang: string;
  conversationId?: string | null;
  t: (key: StringKey) => string;
  disabled: boolean;
  /** False means dictation is supported but microphone permission is off; clicking asks for consent. */
  permissionGranted?: boolean;
  onRequestPermission?: () => void;
  onTranscript: (text: string) => void;
  onPartialTranscript?: (text: string) => void;
  onRecordingStart?: () => void;
  onRecordingCancel?: () => void;
  onError: (message: string) => void;
  /** Changing this value cancels any active dictation (e.g. after sending a message). */
  resetSignal?: number;
  /** Incrementing this after the user accepts the permission prompt starts recording immediately. */
  startSignal?: number;
}) {
  const [recording, setRecording] = useState(false);
  const [working, setWorking] = useState(false);
  const active = useRef<ActiveSession | null>(null);
  const generation = useRef(0);
  const onPartialRef = useRef(onPartialTranscript);
  const onCancelRef = useRef(onRecordingCancel);
  onPartialRef.current = onPartialTranscript;
  onCancelRef.current = onRecordingCancel;

  const cancelActive = () => {
    generation.current += 1;
    const current = active.current;
    active.current = null;
    setRecording(false);
    if (!current) return;
    if (current.mode === "stream") {
      void current.live.stop().catch(() => {});
      if (typeof api.cancelTranscribeStream === "function") {
        void api.cancelTranscribeStream(token, current.sessionId).catch(() => {});
      }
    } else {
      void current.recording.stop().catch(() => {});
    }
    onCancelRef.current?.();
  };

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (
        event.source === window.parent &&
        isTrustedHostOrigin(event.origin) &&
        event.data?.type === "molchat-host-hidden"
      ) {
        cancelActive();
      }
    };
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      cancelActive();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (resetSignal === undefined || resetSignal === 0) return;
    cancelActive();
    setWorking(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetSignal]);

  // Revoking microphone permission in Settings stops any live capture AND aborts any
  // in-flight startup (`getUserMedia` / `AudioWorklet`) immediately via `generation`.
  useEffect(() => {
    if (!permissionGranted) {
      cancelActive();
      setWorking(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [permissionGranted]);

  const startRef = useRef<(() => Promise<void>) | null>(null);
  const lastStartSignal = useRef(startSignal ?? 0);
  useEffect(() => {
    if (startSignal === undefined || startSignal === 0 || startSignal === lastStartSignal.current) {
      return;
    }
    lastStartSignal.current = startSignal;
    if (permissionGranted && !disabled && !recording && !working) {
      void startRef.current?.();
    }
  }, [startSignal, permissionGranted, disabled, recording, working]);

  if (!isVoiceSupported()) return null;

  const drainStream = (sess: StreamSession, startedGen: number) => {
    if (sess.inFlight || sess.pending.length === 0) return;
    if (startedGen !== generation.current || active.current !== sess) return;
    const batch = concatInt16(sess.pending.splice(0, sess.pending.length));
    if (batch.length === 0) return;
    const promise = api
      .pushTranscribeChunk(token, sess.sessionId, batch)
      .then((res) => {
        if (startedGen !== generation.current || active.current !== sess) return;
        const text = (res.text || "").trim();
        if (text && text !== sess.lastText) {
          sess.lastText = text;
          onPartialRef.current?.(text);
        }
      })
      .catch(() => {
        // Transient chunk errors are non-fatal; final flush still runs cleanly on Stop.
      })
      .finally(() => {
        if (sess.inFlight === promise) sess.inFlight = null;
        if (sess.pending.length > 0 && startedGen === generation.current && active.current === sess) {
          drainStream(sess, startedGen);
        }
      });
    sess.inFlight = promise;
  };

  const toggle = async () => {
    if (working) return;
    if (!recording) {
      if (!permissionGranted) {
        onRequestPermission?.();
        return;
      }
      setWorking(true);
      const started = generation.current;
      try {
        // Try low-latency real-time streaming first (live text in composer as you speak)
        const canStream =
          typeof startLiveRecording === "function" &&
          typeof api.startTranscribeStream === "function" &&
          typeof api.pushTranscribeChunk === "function" &&
          typeof api.finishTranscribeStream === "function";

        if (canStream) {
          let streamInfo: { session_id: string; lang: string } | null = null;
          try {
            streamInfo = conversationId
              ? await api.startTranscribeStream(token, lang, conversationId)
              : await api.startTranscribeStream(token, lang);
          } catch (err) {
            // Permission denied / disabled on server -> fail immediately instead of recording doomed audio.
            if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
              throw err;
            }
            // 501 / non-streaming backend -> gracefully fall back to batch WAV recording
            streamInfo = null;
          }
          if (started !== generation.current) {
            if (streamInfo && typeof api.cancelTranscribeStream === "function") {
              void api.cancelTranscribeStream(token, streamInfo.session_id).catch(() => {});
            }
            return;
          }
          if (streamInfo) {
            const pending: Int16Array[] = [];
            let sessRef: StreamSession | null = null;
            try {
              const live = await startLiveRecording((pcm16) => {
                if (started !== generation.current) return;
                if (sessRef) {
                  sessRef.pending.push(pcm16);
                  drainStream(sessRef, started);
                } else {
                  pending.push(pcm16);
                }
              });
              if (started !== generation.current) {
                await live.stop().catch(() => {});
                if (typeof api.cancelTranscribeStream === "function") {
                  void api.cancelTranscribeStream(token, streamInfo.session_id).catch(() => {});
                }
                return;
              }
              const sess: StreamSession = {
                mode: "stream",
                sessionId: streamInfo.session_id,
                live,
                pending,
                inFlight: null,
                lastText: "",
              };
              sessRef = sess;
              active.current = sess;
              onRecordingStart?.();
              setRecording(true);
              if (sess.pending.length > 0) drainStream(sess, started);
              return;
            } catch (micErr) {
              if (typeof api.cancelTranscribeStream === "function") {
                void api.cancelTranscribeStream(token, streamInfo.session_id).catch(() => {});
              }
              throw micErr;
            }
          }
        }

        // Batch WAV fallback (non-streaming STT or mocked legacy environments)
        const rec = await startRecording();
        if (started !== generation.current) {
          await rec.stop();
          return;
        }
        active.current = { mode: "batch", recording: rec };
        onRecordingStart?.();
        setRecording(true);
      } catch (error) {
        if (started !== generation.current) return;
        const errorName =
          typeof error === "object" && error !== null && "name" in error ? error.name : "";
        onRecordingCancel?.();
        onError(
          t(
            error instanceof ApiError
              ? "voice.transcribeError"
              : typeof errorName === "string" && ["NotAllowedError", "SecurityError"].includes(errorName)
                ? "voice.permission"
                : "voice.error",
          ),
        );
      } finally {
        setWorking(false);
      }
      return;
    }

    setRecording(false);
    setWorking(true);
    const started = generation.current;
    const current = active.current;
    active.current = null;
    try {
      if (!current) return;
      if (current.mode === "stream") {
        const tail = await current.live.stop();
        if (started !== generation.current) {
          if (typeof api.cancelTranscribeStream === "function") {
            void api.cancelTranscribeStream(token, current.sessionId).catch(() => {});
          }
          return;
        }
        if (tail.length > 0) current.pending.push(tail);
        if (current.inFlight) {
          await current.inFlight.catch(() => {});
        }
        if (started !== generation.current) return;
        const remaining = concatInt16(current.pending.splice(0, current.pending.length));
        const finished = await api.finishTranscribeStream(token, current.sessionId, remaining);
        if (started !== generation.current) return;
        const finalText = (finished.text || current.lastText || "").trim();
        if (!finalText) {
          onRecordingCancel?.();
          onError(t("voice.noSpeech"));
        } else {
          onTranscript(finalText);
        }
        return;
      }

      const raw = await current.recording.stop();
      if (started !== generation.current) return;
      if (!raw || raw.size === 0) throw new Error("empty");
      const wav = await toWavMono16(raw);
      if (started !== generation.current) return;
      const text = conversationId
        ? await api.transcribe(token, wav, lang, conversationId)
        : await api.transcribe(token, wav, lang);
      if (started !== generation.current) return;
      if (!text.trim()) {
        onRecordingCancel?.();
        onError(t("voice.noSpeech"));
      } else {
        onTranscript(text);
      }
    } catch {
      if (started === generation.current) {
        onRecordingCancel?.();
        onError(t("voice.transcribeError"));
      }
    } finally {
      setWorking(false);
    }
  };

  startRef.current = toggle;

  const label = working
    ? t("voice.working")
    : recording
      ? t("voice.stop")
      : !permissionGranted
        ? t("voice.requestPermission")
        : t("voice.record");

  return (
    <button
      type="button"
      onClick={() => void toggle()}
      disabled={disabled || working}
      aria-pressed={recording}
      data-permission={permissionGranted ? "granted" : "prompt"}
      title={label}
      aria-label={label}
      className={
        recording
          ? "voice-button recording"
          : !permissionGranted
            ? "voice-button needs-permission"
            : "voice-button"
      }
    >
      {recording ? <StopIcon /> : <MicIcon />}
    </button>
  );
}
