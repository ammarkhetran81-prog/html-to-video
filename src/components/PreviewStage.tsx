import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, RotateCcw, Square } from 'lucide-react';
import { ResolutionPreset } from '../constants/samples';
import { buildSandboxedSrcDoc, formatElapsedMmSs } from '../utils/recorder';

interface PreviewStageProps {
  activeHtml: string | null;
  previewKey: number;
  resolution: ResolutionPreset;
  isRecording: boolean;
  elapsedSeconds: number;
  metaDurationSeconds: number | null;
  fps: 30 | 60;
  captureTargetRef: React.RefObject<HTMLDivElement | null>;
  iframeRef: React.RefObject<HTMLIFrameElement | null>;
  onIframeLoad: () => void;
  onPreviewClick: () => void;
  onResetClick: () => void;
  onStopNow: () => void;
}

export const PreviewStage: React.FC<PreviewStageProps> = ({
  activeHtml,
  previewKey,
  resolution,
  isRecording,
  elapsedSeconds,
  metaDurationSeconds,
  fps,
  captureTargetRef,
  iframeRef,
  onIframeLoad,
  onPreviewClick,
  onResetClick,
  onStopNow,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [boxSize, setBoxSize] = useState<{ width: number; height: number }>({
    width: 360,
    height: 480,
  });

  const srcDocHtml = useMemo(
    () => (activeHtml !== null ? buildSandboxedSrcDoc(activeHtml) : null),
    [activeHtml]
  );

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const updateSize = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width > 0 && rect.height > 0) {
        setBoxSize({ width: rect.width, height: rect.height });
      }
    };

    updateSize();
    const observer = new ResizeObserver(updateSize);
    observer.observe(el);
    window.addEventListener('resize', updateSize);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', updateSize);
    };
  }, [isRecording, resolution.key]);

  const scale = Math.min(
    boxSize.width / resolution.width,
    boxSize.height / resolution.height
  );

  const scaledWidth = Math.max(1, Math.floor(resolution.width * scale));
  const scaledHeight = Math.max(1, Math.floor(resolution.height * scale));

  if (isRecording) {
    const detectionHint =
      metaDurationSeconds !== null
        ? `Auto-stop on VIDEO_END or ${metaDurationSeconds}s meta`
        : 'Auto-stop on VIDEO_END or animation end';

    return (
      <div
        className="fixed inset-0 z-50 flex flex-col bg-[#07090F] p-4 sm:p-6"
        role="dialog"
        aria-label="Recording in progress"
      >
        {/* Top live status bar (kept outside captureTargetRef so it is excluded from video crop) */}
        <div className="mx-auto mb-4 w-full max-w-3xl rounded-xl border border-white/10 bg-[#12151E] px-4 py-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="inline-flex items-center gap-2 text-sm font-semibold text-red-400 whitespace-nowrap shrink-0">
                <span
                  className="h-2.5 w-2.5 rounded-full bg-red-500 animate-pulse"
                  aria-hidden="true"
                />
                Recording
              </span>
              <span className="font-mono text-sm font-semibold tabular-nums text-slate-100 whitespace-nowrap shrink-0">
                {formatElapsedMmSs(elapsedSeconds)}
              </span>
              <span className="hidden sm:inline text-xs text-slate-400 truncate">
                {resolution.label} <span aria-hidden="true">·</span> {fps} FPS <span aria-hidden="true">·</span> {detectionHint}
              </span>
            </div>

            <button
              type="button"
              onClick={onStopNow}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-red-500/45 bg-red-500/20 px-3.5 py-1.5 text-xs font-semibold text-red-100 transition-colors hover:bg-red-500/30 focus-visible:outline-2 focus-visible:outline-red-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Stop Now
            </button>
          </div>
        </div>

        {/* Maximized stage viewport */}
        <div
          ref={containerRef}
          className="relative flex flex-1 min-h-0 w-full items-center justify-center"
        >
          <div
            ref={captureTargetRef}
            style={{ width: scaledWidth, height: scaledHeight }}
            className="relative overflow-hidden bg-black shadow-2xl"
          >
            {srcDocHtml !== null && (
              <iframe
                ref={iframeRef}
                key={previewKey}
                title="HTML Animation Capture Stage"
                srcDoc={srcDocHtml}
                sandbox="allow-scripts"
                onLoad={onIframeLoad}
                style={{
                  width: resolution.width,
                  height: resolution.height,
                  transform: `scale(${scale})`,
                  transformOrigin: 'top left',
                }}
                className="block border-0 bg-black"
              />
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <section className="flex flex-col rounded-xl border border-white/10 bg-[#12151E] p-4 sm:p-5 h-full">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Preview Stage
          </h2>
          <p className="mt-0.5 text-xs text-slate-400 font-mono tabular-nums">
            {resolution.label} <span aria-hidden="true">·</span> {resolution.aspectLabel} <span aria-hidden="true">·</span> {fps} FPS
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onPreviewClick}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            Preview
          </button>
          <button
            type="button"
            onClick={onResetClick}
            disabled={activeHtml === null}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 bg-white/5 px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Measured stage wrapper */}
      <div
        ref={containerRef}
        className="relative flex flex-1 min-h-[340px] sm:min-h-[440px] lg:min-h-[520px] w-full items-center justify-center rounded-lg border border-white/8 bg-[#090B0F] p-3"
      >
        {srcDocHtml !== null ? (
          <div
            ref={captureTargetRef}
            style={{ width: scaledWidth, height: scaledHeight }}
            className="relative overflow-hidden bg-black ring-1 ring-white/12"
          >
            <iframe
              ref={iframeRef}
              key={previewKey}
              title="HTML Animation Preview"
              srcDoc={srcDocHtml}
              sandbox="allow-scripts"
              onLoad={onIframeLoad}
              style={{
                width: resolution.width,
                height: resolution.height,
                transform: `scale(${scale})`,
                transformOrigin: 'top left',
              }}
              className="block border-0 bg-black"
            />
          </div>
        ) : (
          <div
            ref={captureTargetRef}
            style={{ width: scaledWidth, height: scaledHeight }}
            className="flex flex-col items-center justify-center border border-dashed border-white/12 bg-[#0B0D12] px-6 text-center"
          >
            <p className="font-display text-sm font-medium text-slate-200">
              Stage ready at {resolution.label}
            </p>
            <p className="mt-1.5 max-w-xs text-xs leading-relaxed text-slate-400">
              Click Preview to test your HTML, or Start Recording / Preview to capture it automatically until it ends.
            </p>
            <button
              type="button"
              onClick={onPreviewClick}
              className="mt-4 inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              Preview
            </button>
          </div>
        )}
      </div>
    </section>
  );
};
