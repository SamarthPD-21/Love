"use client";

import { useState, useRef, useEffect } from "react";
import { UploadCloud, X, Film, Loader2 } from "lucide-react";
import api from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { cn, isVideoUrl, sized } from "@/lib/utils";

interface ImageUploadProps {
  value: string[];
  onChange: (urls: string[]) => void;
  onUploadSettled?: () => void;
  maxFiles?: number;
  className?: string;
}

export function ImageUpload({
  value = [],
  onChange,
  onUploadSettled,
  maxFiles = 10,
  className,
}: ImageUploadProps) {
  const [isUploading, setIsUploading] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const showToast = useToastStore((s) => s.showToast);
  // The list as it is when an upload ends, not as it was when it began.
  const latest = useRef(value);
  useEffect(() => {
    latest.current = value;
  });
  const uploading = useRef<AbortController | null>(null);
  // Taken off screen, an upload under way is dropped rather than landing later.
  useEffect(() => () => uploading.current?.abort(), []);

  const handleFiles = async (files: FileList) => {
    // A locked form takes no dropped files either.
    if (files.length === 0 || fileInputRef.current?.matches(":disabled")) return;
    
    // Check if we exceed max files
    if (value.length + files.length > maxFiles) {
      showToast(`You can only upload up to ${maxFiles} files`, "error");
      return;
    }

    setIsUploading(true);
    setProgress(10);
    const formData = new FormData();
    for (let i = 0; i < files.length; i++) {
      formData.append("files", files[i]);
    }

    const controller = new AbortController();
    uploading.current = controller;
    try {
      const response = await api.post("/upload", formData, {
        signal: controller.signal,
        headers: {
          "Content-Type": "multipart/form-data",
        },
        onUploadProgress: (progressEvent) => {
          if (progressEvent.total) {
            const percentage = Math.round((progressEvent.loaded * 90) / progressEvent.total) + 10;
            setProgress(percentage);
          }
        },
      });

      if (response.data?.urls) {
        if (!controller.signal.aborted) onChange([...latest.current, ...response.data.urls]);
      }
    } catch (error) {
      if (controller.signal.aborted) return;
      console.error("Upload error:", error);
      showToast("Failed to upload files. Please try again.", "error");
    } finally {
      setIsUploading(false);
      onUploadSettled?.();
      setProgress(0);
    }
  };

  const handleDrag = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.type === "dragenter" || e.type === "dragover") {
      setDragActive(true);
    } else if (e.type === "dragleave") {
      setDragActive(false);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer.files && e.dataTransfer.files[0]) {
      handleFiles(e.dataTransfer.files);
    }
  };

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    e.preventDefault();
    if (e.target.files && e.target.files[0]) {
      handleFiles(e.target.files);
    }
  };

  const removeFile = (indexToRemove: number) => {
    const updated = value.filter((_, idx) => idx !== indexToRemove);
    onChange(updated);
  };

  return (
    <div
      data-pending={isUploading ? "Photos are still uploading. Wait for them to finish first." : undefined}
      className={cn("space-y-4", className)}
    >
      {/* Upload Zone */}
      {value.length < maxFiles && (
        <div
          onDragEnter={handleDrag}
          onDragOver={handleDrag}
          onDragLeave={handleDrag}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          className={cn(
            "border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center cursor-pointer transition-all duration-200",
            dragActive
              ? "border-primary bg-primary/5"
              : "border-border hover:border-primary/50 hover:bg-muted/30",
            isUploading && "pointer-events-none opacity-50"
          )}
        >
          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept="image/*,video/*"
            onChange={handleChange}
            className="hidden"
          />
          {isUploading ? (
            <div role="status" className="flex flex-col items-center gap-3">
              <span className="sr-only">Uploading files ({progress}%)</span>
              <Loader2 aria-hidden="true" className="w-10 h-10 text-primary animate-spin" />
              <p aria-hidden="true" className="text-sm font-medium text-muted-foreground">
                Uploading files ({progress}%)
              </p>
              <div className="w-48 bg-muted rounded-full h-1.5 overflow-hidden">
                <div
                  className="bg-primary h-1.5 w-full origin-left transition-transform duration-300 ease-linear"
                  style={{ transform: `scaleX(${progress / 100})` }}
                />
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-2 text-center">
              <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center text-primary mb-2">
                <UploadCloud className="w-6 h-6" />
              </div>
              <p className="text-sm font-semibold text-foreground">
                Drag & drop photos & videos here
              </p>
              <p className="text-xs text-muted-foreground">
                or click to browse from your device (Max {maxFiles - value.length} more)
              </p>
            </div>
          )}
        </div>
      )}

      {/* Uploaded File Previews */}
      {value.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
          {value.map((url, idx) => (
            <div
              key={url}
              className="relative aspect-square rounded-xl overflow-hidden border border-border group"
            >
              {isVideoUrl(url) ? (
                <div className="w-full h-full bg-muted text-foreground flex items-center justify-center relative">
                  <video src={url} className="w-full h-full object-cover" />
                  <div className="absolute inset-0 bg-black/30 flex items-center justify-center">
                    <Film className="w-6 h-6 text-white" />
                  </div>
                </div>
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img decoding="async" src={sized(url, 320)} alt={`Upload preview ${idx}`} className="w-full h-full object-cover" />
              )}
              {/* Delete Button */}
              <button
                type="button"
                aria-label="Remove photo"
                onClick={() => removeFile(idx)}
                className="absolute top-2 right-2 p-1.5 rounded-full bg-black/60 text-white hover:bg-black/80 sm:opacity-0 sm:group-hover:opacity-100 sm:group-focus-within:opacity-100 transition-opacity duration-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
