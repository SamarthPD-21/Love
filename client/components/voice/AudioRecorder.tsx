"use client";

import { useState, useRef, useEffect } from "react";
import { Mic, Square, Play, Trash2, Check, Loader2, Pause } from "lucide-react";
import api from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { cn } from "@/lib/utils";

interface AudioRecorderProps {
  /** Resolving false keeps the recording, to be tried again. */
  onUploadComplete: (url: string, duration: number) => void | Promise<boolean>;
  className?: string;
}

export function AudioRecorder({ onUploadComplete, className }: AudioRecorderProps) {
  const [finalizing, setFinalizing] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [recordTime, setRecordTime] = useState(0);
  const [isPlayingPreview, setIsPlayingPreview] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const showToast = useToastStore((s) => s.showToast);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<NodeJS.Timeout | null>(null);
  const audioPreviewRef = useRef<HTMLAudioElement | null>(null);

  const goneRef = useRef(false);
  const startingRef = useRef(false);
  const uploadRef = useRef<AbortController | null>(null);
  /** Where this recording already is, so trying again doesn't upload it twice. */
  const uploadedRef = useRef<string | null>(null);
  // The newest callback: what it saves may be edited while the upload runs.
  const doneRef = useRef(onUploadComplete);
  useEffect(() => {
    doneRef.current = onUploadComplete;
  });

  useEffect(() => {
    return () => {
      if (audioUrl) URL.revokeObjectURL(audioUrl);
    };
  }, [audioUrl]);

  // Taken off screen: the microphone stops and nothing more is attached.
  useEffect(() => {
    goneRef.current = false;
    return () => {
      goneRef.current = true;
      uploadRef.current?.abort();
      if (timerRef.current) clearInterval(timerRef.current);
      const recorder = mediaRecorderRef.current;
      if (!recorder) return;
      recorder.ondataavailable = null;
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
      recorder.stream.getTracks().forEach((track) => track.stop());
    };
  }, []);

  const startRecording = async () => {
    // A second tap while the browser is still asking would leave a microphone behind.
    if (startingRef.current) return;
    startingRef.current = true;
    uploadedRef.current = null;
    audioChunksRef.current = [];
    setRecordedBlob(null);
    setAudioUrl(null);
    setRecordTime(0);

    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (goneRef.current) return stream.getTracks().forEach((track) => track.stop());
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = (event) => {
        if (event.data.size > 0) {
          audioChunksRef.current.push(event.data);
        }
      };

      const release = () => {
        mediaRecorder.stream.getTracks().forEach((track) => track.stop());
        if (timerRef.current) clearInterval(timerRef.current);
        setIsRecording(false);
        setFinalizing(false);
      };
      // What was recorded until then still arrives, and onstop keeps it.
      mediaRecorder.onerror = () => {
        release();
        showToast("The recording stopped early.", "error");
      };

      mediaRecorder.onstop = () => {
        release();
        if (!audioChunksRef.current.length) return;
        const audioBlob = new Blob(audioChunksRef.current, { type: "audio/webm" });
        const url = URL.createObjectURL(audioBlob);
        setRecordedBlob(audioBlob);
        setAudioUrl(url);
      };

      mediaRecorder.start();
      setIsRecording(true);

      timerRef.current = setInterval(() => {
        setRecordTime((prev) => prev + 1);
      }, 1000);
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      mediaRecorderRef.current = null;
      console.error("Error starting recording:", error);
      const denied = !stream && error instanceof DOMException && error.name === "NotAllowedError";
      showToast(denied ? "Microphone access denied." : "Could not start recording.", "error");
    } finally {
      startingRef.current = false;
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      setFinalizing(true);
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }
  };

  const deleteRecording = () => {
    uploadedRef.current = null;
    setRecordedBlob(null);
    setAudioUrl(null);
    setRecordTime(0);
    setIsPlayingPreview(false);
  };

  const togglePreview = () => {
    if (!audioPreviewRef.current) return;

    if (isPlayingPreview) {
      audioPreviewRef.current.pause();
      setIsPlayingPreview(false);
    } else {
      audioPreviewRef.current.play();
      setIsPlayingPreview(true);
    }
  };

  const handlePreviewEnded = () => {
    setIsPlayingPreview(false);
  };

  const handleUpload = async () => {
    if (!recordedBlob) return;

    setIsUploading(true);
    try {
      if (!uploadedRef.current) {
        const formData = new FormData();
        // Convert blob to file name
        const file = new File([recordedBlob], "voicenote.webm", { type: "audio/webm" });
        formData.append("files", file);
        uploadRef.current = new AbortController();
        const response = await api.post("/upload", formData, {
          headers: {
            "Content-Type": "multipart/form-data",
          },
          signal: uploadRef.current.signal,
        });
        uploadedRef.current = response.data?.urls?.[0] ?? null;
      }
      if (goneRef.current || !uploadedRef.current) return;
      if ((await doneRef.current(uploadedRef.current, recordTime)) !== false) deleteRecording();
    } catch (error) {
      if (goneRef.current) return;
      console.error("Upload voice note error:", error);
      showToast("Failed to upload audio file. Please try again.", "error");
    } finally {
      setIsUploading(false);
    }
  };

  const formatTime = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <div
      data-pending={isRecording || finalizing || isUploading || audioUrl ? "Your voice note isn't attached yet. Attach it with the tick, or cancel the recording, first." : undefined}
      className={cn("glass rounded-2xl p-6 flex flex-col items-center justify-center space-y-4 border border-border/40", className)}>
      {audioUrl && (
        <audio
          ref={audioPreviewRef}
          src={audioUrl}
          onEnded={handlePreviewEnded}
          className="hidden"
        />
      )}

      {/* Timer / Info */}
      <div className="text-center">
        {isRecording ? (
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-destructive animate-ping" />
            <p className="text-sm font-semibold text-destructive tabular-nums">
              Recording {formatTime(recordTime)}
            </p>
          </div>
        ) : audioUrl ? (
          <p className="text-sm font-semibold text-foreground">
            Voice Note Preview ({formatTime(recordTime)})
          </p>
        ) : (
          <p className="text-sm font-semibold text-muted-foreground">
            Tap the mic to record a note
          </p>
        )}
      </div>

      {/* Main Buttons Row */}
      <div className="flex items-center justify-center gap-4">
        {/* Delete Preview button */}
        {audioUrl && !isUploading && (
          <button
            type="button"
            onClick={deleteRecording}
            className="p-3 bg-muted hover:bg-muted/80 text-muted-foreground rounded-full transition-colors"
            title="Delete recording"
          >
            <Trash2 className="w-5 h-5" />
          </button>
        )}

        {/* Record Trigger */}
        {!audioUrl ? (
          <button
            type="button"
            aria-label={isRecording ? "Stop recording" : "Start recording"}
            disabled={finalizing}
            onClick={isRecording ? stopRecording : startRecording}
            className={cn(
              "w-16 h-16 rounded-full flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all duration-200",
              isRecording
                ? "bg-destructive text-destructive-foreground animate-pulse"
                : "bg-primary text-primary-foreground"
            )}
          >
            {isRecording ? <Square className="w-6 h-6 fill-current" /> : <Mic className="w-7 h-7" />}
          </button>
        ) : (
          /* Play Preview Toggle */
          <button
            type="button"
            onClick={togglePreview}
            className="w-16 h-16 rounded-full bg-primary text-primary-foreground flex items-center justify-center shadow-lg hover:scale-105 active:scale-95 transition-all duration-200"
          >
            {isPlayingPreview ? <Pause className="w-6 h-6 fill-current" /> : <Play className="w-6 h-6 fill-current ml-0.5" />}
          </button>
        )}

        {/* Confirm Upload button */}
        {audioUrl && (
          <button
            type="button"
            onClick={handleUpload}
            disabled={isUploading}
            className="p-3 bg-success text-success-foreground hover:bg-success-foreground hover:text-success rounded-full shadow-md transition-colors disabled:opacity-50"
            title="Upload recording"
          >
            {isUploading ? (
              <Loader2 className="w-5 h-5 animate-spin" />
            ) : (
              <Check className="w-5 h-5" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
