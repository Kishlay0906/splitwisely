"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";
import { api, groupPath, message, readFile } from "@/lib/api";
export default function Recorder({
  group,
  onText,
  onError,
}: {
  group: string;
  onText: (text: string, sample: boolean) => void;
  onError: (s: string) => void;
}) {
  const [state, setState] = useState<
    "idle" | "requesting" | "recording" | "sending"
  >("idle");
  const [level, setLevel] = useState(0);
  const rec = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const context = useRef<AudioContext | null>(null);
  const loop = useRef(0);
  const alive = useRef(false);
  const generation = useRef(0);
  const lastAudio = useRef<Blob | null>(null);
  const [retry, setRetry] = useState(false);
  function stopTracks() {
    cancelAnimationFrame(loop.current);
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    if (context.current) void context.current.close().catch(() => {});
    context.current = null;
  }
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      generation.current += 1;
      if (rec.current?.state === "recording") rec.current.stop();
      stopTracks();
    };
  }, []);
  async function send(blob: Blob, attempt = generation.current) {
    setState("sending");
    setRetry(false);
    try {
      const data = await readFile(blob);
      const result = await api<{ text: string; sample: boolean }>(
        groupPath(group) + "/transcribe",
        "POST",
        { mime: blob.type.split(";")[0], data },
      );
      if (alive.current && attempt === generation.current)
        onText(result.text, result.sample);
    } catch (e) {
      if (alive.current && attempt === generation.current) {
        onError(message(e));
        setRetry(true);
      }
    } finally {
      if (alive.current && attempt === generation.current) setState("idle");
    }
  }
  async function start() {
    onError("");
    const attempt = ++generation.current;
    setRetry(false);
    setState("requesting");
    try {
      if (
        !navigator.mediaDevices?.getUserMedia ||
        typeof MediaRecorder === "undefined"
      )
        throw Error(
          "This browser needs microphone access over HTTPS or localhost. You can also type the expense.",
        );
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!alive.current || attempt !== generation.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      streamRef.current = stream;
      const r = new MediaRecorder(stream);
      rec.current = r;
      const chunks: BlobPart[] = [];
      r.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      r.onstop = () => {
        if (!alive.current || attempt !== generation.current) return;
        stopTracks();
        const blob = new Blob(chunks, { type: r.mimeType });
        lastAudio.current = blob;
        void send(blob);
      };
      const ctx = new AudioContext();
      context.current = ctx;
      const an = ctx.createAnalyser();
      ctx.createMediaStreamSource(stream).connect(an);
      an.fftSize = 256;
      const bins = new Uint8Array(an.frequencyBinCount);
      const tick = () => {
        an.getByteFrequencyData(bins);
        setLevel(
          Math.min(100, (bins.reduce((a, b) => a + b, 0) / bins.length) * 2),
        );
        loop.current = requestAnimationFrame(tick);
      };
      r.start();
      tick();
      setState("recording");
    } catch (e) {
      if (attempt !== generation.current) return;
      stopTracks();
      if (alive.current) {
        setState("idle");
        onError(message(e));
      }
    }
  }
  function cancel() {
    generation.current += 1;
    if (rec.current?.state === "recording") rec.current.stop();
    stopTracks();
    setState("idle");
  }
  return (
    <div className="record">
      {state === "idle" ? (
        <>
          <button className="text-action" type="button" onClick={start}>
            <Mic size={16} />
            Record voice
          </button>
          {retry && (
            <button
              type="button"
              onClick={() => {
                if (lastAudio.current) void send(lastAudio.current);
              }}
            >
              Retry transcription
            </button>
          )}
        </>
      ) : state === "recording" ? (
        <>
          <meter
            aria-label="Microphone level"
            min="0"
            max="100"
            value={level}
          />
          <button type="button" onClick={() => rec.current?.stop()}>
            <Square size={14} />
            Stop
          </button>
          <button type="button" onClick={cancel}>
            <X size={15} />
            Cancel
          </button>
        </>
      ) : (
        <span aria-live="polite">
          {state === "sending" ? "Transcribing…" : "Waiting for microphone…"}{" "}
          <button type="button" onClick={cancel}>
            Cancel
          </button>
        </span>
      )}
    </div>
  );
}
