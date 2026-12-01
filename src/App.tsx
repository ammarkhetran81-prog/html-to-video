import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileCode2,
  Trash2,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  buildAiPrompt,
  DEFAULT_SAMPLE_HTML,
  getResolutionPreset,
  RESOLUTION_PRESETS,
  ResolutionKey,
} from './constants/samples';
import { PreviewStage } from './components/PreviewStage';
import { PromptModal } from './components/PromptModal';
import { RecordedVideoResult, ResultPanel, StopReason } from './components/ResultPanel';
import {
  ANIM_STATE_MESSAGE_TYPE,
  AUTO_DETECT_STILL_MS,
  CropTargetApi,
  getSupportedWebmMimeType,
  isDisplayMediaSupported,
  isRunningInIframe,
  MAX_RECORDING_SECONDS,
  META_DURATION_BUFFER_SECONDS,
  parseMetaVideoDuration,
  requestCurrentTabStream,
} from './utils/recorder';

function nextAnimationFrame(): Promise<void> {
  return new Promise((resolve) => requestAnimationFrame(() => resolve()));
}

export default function App() {
  const [code, setCode] = useState<string>(DEFAULT_SAMPLE_HTML);
  const [activeHtml, setActiveHtml] = useState<string | null>(null);
  const [previewKey, setPreviewKey] = useState<number>(1);

  const [resolutionKey, setResolutionKey] = useState<ResolutionKey>('1080x1920');
  const [fps, setFps] = useState<30 | 60>(60);
  const [includeAudio, setIncludeAudio] = useState<boolean>(true);

  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [isAwaitingPermission, setIsAwaitingPermission] = useState<boolean>(false);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [noticeMessage, setNoticeMessage] = useState<string | null>(null);
  const [recordedResult, setRecordedResult] = useState<RecordedVideoResult | null>(null);

  const [promptCopied, setPromptCopied] = useState<boolean>(false);
  const [isPromptModalOpen, setIsPromptModalOpen] = useState<boolean>(false);

  const captureTargetRef = useRef<HTMLDivElement | null>(null);
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const iframeLoadResolveRef = useRef<(() => void) | null>(null);

  // Active recording lifecycle refs
  const isRecordingRef = useRef<boolean>(false);
  const isStoppingRef = useRef<boolean>(false);
  const stopReasonRef = useRef<StopReason>('manual');
  const recordingStartTimeRef = useRef<number>(0);
  const recordedResultUrlRef = useRef<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const displayStreamRef = useRef<MediaStream | null>(null);
  const canvasStreamRef = useRef<MediaStream | null>(null);
  const drawRafRef = useRef<number | null>(null);
  const elapsedRafRef = useRef<number | null>(null);
  const metaStopTimeoutRef = useRef<number | null>(null);
  const safetyStopTimeoutRef = useRef<number | null>(null);

  // Auto-detect fallback refs
  const activeMetaDurationRef = useRef<number | null>(null);
  const iframeAnimsDoneRef = useRef<boolean>(false);
  const lastVisualChangeRef = useRef<number>(0);

  const resolution = useMemo(() => getResolutionPreset(resolutionKey), [resolutionKey]);
  const displayMediaSupported = useMemo(() => isDisplayMediaSupported(), []);
  const inIframe = useMemo(() => isRunningInIframe(), []);
  const detectedMetaDuration = useMemo(() => parseMetaVideoDuration(code), [code]);
  const aiPrompt = useMemo(() => buildAiPrompt(), []);

  const lineCount = useMemo(() => (code ? code.split('\n').length : 0), [code]);
  const charCount = code.length;

  const cleanupRecordingResources = useCallback(() => {
    if (drawRafRef.current !== null) {
      cancelAnimationFrame(drawRafRef.current);
      drawRafRef.current = null;
    }
    if (elapsedRafRef.current !== null) {
      cancelAnimationFrame(elapsedRafRef.current);
      elapsedRafRef.current = null;
    }
    if (metaStopTimeoutRef.current !== null) {
      window.clearTimeout(metaStopTimeoutRef.current);
      metaStopTimeoutRef.current = null;
    }
    if (safetyStopTimeoutRef.current !== null) {
      window.clearTimeout(safetyStopTimeoutRef.current);
      safetyStopTimeoutRef.current = null;
    }
    if (displayStreamRef.current) {
      displayStreamRef.current.getTracks().forEach((track) => track.stop());
      displayStreamRef.current = null;
    }
    if (canvasStreamRef.current) {
      canvasStreamRef.current.getTracks().forEach((track) => track.stop());
      canvasStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
  }, []);

  const stopRecording = useCallback(
    (reason: StopReason) => {
      if (!isRecordingRef.current || isStoppingRef.current) return;
      isStoppingRef.current = true;
      stopReasonRef.current = reason;

      if (metaStopTimeoutRef.current !== null) {
        window.clearTimeout(metaStopTimeoutRef.current);
        metaStopTimeoutRef.current = null;
      }
      if (safetyStopTimeoutRef.current !== null) {
        window.clearTimeout(safetyStopTimeoutRef.current);
        safetyStopTimeoutRef.current = null;
      }

      // Freeze preview immediately so nothing keeps playing after the end
      setActiveHtml(null);

      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== 'inactive') {
        try {
          if (recorder.state === 'recording') {
            try {
              recorder.requestData();
            } catch {
              // ignore if requestData is unavailable
            }
          }
          recorder.stop();
        } catch {
          cleanupRecordingResources();
          isRecordingRef.current = false;
          isStoppingRef.current = false;
          setIsRecording(false);
        }
      } else {
        cleanupRecordingResources();
        isRecordingRef.current = false;
        isStoppingRef.current = false;
        setIsRecording(false);
      }
    },
    [cleanupRecordingResources]
  );

  // Listen for VIDEO_END and animation completion messages from the sandboxed iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) {
        return;
      }

      const data = event.data as { type?: string; allDone?: boolean } | null;
      if (!data || typeof data !== 'object') return;

      // Priority (a): Explicit VIDEO_END signal
      if (data.type === 'VIDEO_END') {
        if (isRecordingRef.current) {
          stopRecording('video-end');
        }
        return;
      }

      // Used by Priority (c): Auto-detect fallback
      if (data.type === ANIM_STATE_MESSAGE_TYPE && typeof data.allDone === 'boolean') {
        iframeAnimsDoneRef.current = data.allDone;
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [stopRecording]);

  useEffect(() => {
    return () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupRecordingResources();
      if (recordedResultUrlRef.current) {
        URL.revokeObjectURL(recordedResultUrlRef.current);
      }
    };
  }, [cleanupRecordingResources]);

  const handleIframeLoad = useCallback(() => {
    if (iframeLoadResolveRef.current) {
      iframeLoadResolveRef.current();
      iframeLoadResolveRef.current = null;
    }
  }, []);

  const handlePreview = useCallback(() => {
    setErrorMessage(null);
    setNoticeMessage(null);
    if (!code.trim()) {
      setErrorMessage('Paste HTML code first before previewing.');
      return;
    }
    if (recordedResultUrlRef.current) {
      URL.revokeObjectURL(recordedResultUrlRef.current);
      recordedResultUrlRef.current = null;
    }
    setRecordedResult(null);
    setActiveHtml(code);
    setPreviewKey((prev) => prev + 1);
  }, [code]);

  const handleReset = useCallback(() => {
    setErrorMessage(null);
    setActiveHtml(null);
  }, []);

  const handleCopyPrompt = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(aiPrompt);
      setPromptCopied(true);
      window.setTimeout(() => setPromptCopied(false), 2200);
    } catch {
      setErrorMessage('Could not access clipboard. Open View prompt to copy manually.');
    }
  }, [aiPrompt]);

  const handleCodeKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        const target = e.currentTarget;
        const start = target.selectionStart;
        const end = target.selectionEnd;
        const updated = code.slice(0, start) + '  ' + code.slice(end);
        setCode(updated);
        requestAnimationFrame(() => {
          target.selectionStart = start + 2;
          target.selectionEnd = start + 2;
        });
      }
    },
    [code]
  );

  const triggerDownload = useCallback((url: string, filename: string) => {
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, []);

  const handleDiscardResult = useCallback(() => {
    if (recordedResultUrlRef.current) {
      URL.revokeObjectURL(recordedResultUrlRef.current);
      recordedResultUrlRef.current = null;
    }
    setRecordedResult(null);
    setNoticeMessage(null);
    setActiveHtml(null);
  }, []);

  const handleStartRecording = useCallback(async () => {
    if (isRecordingRef.current) return;

    setErrorMessage(null);
    setNoticeMessage(null);

    if (!code.trim()) {
      setErrorMessage('Paste HTML code first before recording a video.');
      return;
    }

    if (!displayMediaSupported) {
      setErrorMessage(
        'This browser does not support tab recording. Please use Chrome on a desktop computer.'
      );
      return;
    }

    // Clear any previous result before starting a new recording
    if (recordedResultUrlRef.current) {
      URL.revokeObjectURL(recordedResultUrlRef.current);
      recordedResultUrlRef.current = null;
    }
    setRecordedResult(null);
    setIsAwaitingPermission(true);

    let displayStream: MediaStream;
    try {
      displayStream = await requestCurrentTabStream();
    } catch (err) {
      setIsAwaitingPermission(false);
      const errName = err instanceof Error ? err.name : '';
      const errMessage = err instanceof Error ? err.message : String(err);

      if (errName === 'NotAllowedError') {
        setErrorMessage(
          "Permission was denied. Please click Start again and choose 'Chrome Tab' then 'Share'."
        );
      } else if (errName === 'NotSupportedError') {
        setErrorMessage(
          'This browser does not support tab recording. Please use Chrome on a desktop computer.'
        );
      } else {
        setErrorMessage(errMessage || 'Failed to start screen recording.');
      }
      return;
    }

    setIsAwaitingPermission(false);
    displayStreamRef.current = displayStream;

    const videoTrack = displayStream.getVideoTracks()[0];
    if (!videoTrack) {
      cleanupRecordingResources();
      setErrorMessage('No video track was returned from screen capture.');
      return;
    }

    let streamEndedEarly = false;
    const handleStreamEnded = () => {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        stopRecording('stream-ended');
      } else {
        streamEndedEarly = true;
        if (isRecordingRef.current) {
          stopRecording('stream-ended');
        }
      }
    };
    videoTrack.addEventListener('ended', handleStreamEnded);

    const metaDuration = parseMetaVideoDuration(code);
    activeMetaDurationRef.current = metaDuration;
    iframeAnimsDoneRef.current = false;

    isRecordingRef.current = true;
    isStoppingRef.current = false;
    stopReasonRef.current = 'manual';
    setElapsedSeconds(0);
    setIsRecording(true);
    setActiveHtml(code);
    setPreviewKey((prev) => prev + 1);

    // Wait for maximized stage layout and iframe frame 0
    await new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      };
      iframeLoadResolveRef.current = done;
      window.setTimeout(done, 400);
    });
    await nextAnimationFrame();
    await nextAnimationFrame();

    // Guard if user stopped early during layout settle
    if (!isRecordingRef.current || isStoppingRef.current || streamEndedEarly) {
      cleanupRecordingResources();
      isRecordingRef.current = false;
      isStoppingRef.current = false;
      setIsRecording(false);
      setActiveHtml(null);
      return;
    }

    const targetEl = captureTargetRef.current;
    const trackSettings = videoTrack.getSettings() as MediaTrackSettings & {
      displaySurface?: string;
    };
    const isBrowserTabSurface = trackSettings.displaySurface === 'browser';

    let croppedViaApi = false;
    const globalWithCrop = window as unknown as { CropTarget?: CropTargetApi };
    if (
      targetEl &&
      isBrowserTabSurface &&
      globalWithCrop.CropTarget &&
      typeof (videoTrack as unknown as { cropTo?: (t: unknown) => Promise<void> }).cropTo ===
        'function'
    ) {
      try {
        const cropTarget = await globalWithCrop.CropTarget.fromElement(targetEl);
        await (videoTrack as unknown as { cropTo: (t: unknown) => Promise<void> }).cropTo(
          cropTarget
        );
        croppedViaApi = true;
        await nextAnimationFrame();
      } catch {
        croppedViaApi = false;
      }
    }

    const videoEl = document.createElement('video');
    videoEl.muted = true;
    videoEl.playsInline = true;
    videoEl.srcObject = displayStream;

    try {
      await new Promise<void>((resolve, reject) => {
        const onLoaded = () => {
          videoEl.removeEventListener('loadeddata', onLoaded);
          resolve();
        };
        const onErr = () => {
          videoEl.removeEventListener('error', onErr);
          reject(new Error('Video stream failed to load'));
        };
        if (videoEl.readyState >= 2) {
          resolve();
          return;
        }
        videoEl.addEventListener('loadeddata', onLoaded);
        videoEl.addEventListener('error', onErr);
        window.setTimeout(() => resolve(), 500);
      });
      await videoEl.play();
    } catch {
      cleanupRecordingResources();
      isRecordingRef.current = false;
      isStoppingRef.current = false;
      setIsRecording(false);
      setActiveHtml(null);
      setErrorMessage('Failed to read frames from the captured tab stream.');
      return;
    }

    const canvas = document.createElement('canvas');
    canvas.width = resolution.width;
    canvas.height = resolution.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      cleanupRecordingResources();
      isRecordingRef.current = false;
      isStoppingRef.current = false;
      setIsRecording(false);
      setActiveHtml(null);
      setErrorMessage('Could not initialize recording canvas.');
      return;
    }

    // Small offscreen canvas for Priority (c) visual-change detection
    const diffCanvas = document.createElement('canvas');
    diffCanvas.width = 48;
    diffCanvas.height = 48;
    const diffCtx = diffCanvas.getContext('2d', { willReadFrequently: true });
    let prevSampleData: Uint8ClampedArray | null = null;
    let lastDiffCheckTime = performance.now();

    const drawFrame = () => {
      const vw = videoEl.videoWidth;
      const vh = videoEl.videoHeight;
      if (vw > 0 && vh > 0) {
        if (croppedViaApi) {
          ctx.drawImage(videoEl, 0, 0, vw, vh, 0, 0, canvas.width, canvas.height);
        } else if (isBrowserTabSurface && targetEl) {
          const rect = targetEl.getBoundingClientRect();
          const scaleX = vw / Math.max(1, window.innerWidth);
          const scaleY = vh / Math.max(1, window.innerHeight);
          const sx = Math.max(0, rect.left * scaleX);
          const sy = Math.max(0, rect.top * scaleY);
          const sw = Math.min(vw - sx, rect.width * scaleX);
          const sh = Math.min(vh - sy, rect.height * scaleY);
          if (sw > 0 && sh > 0) {
            ctx.drawImage(videoEl, sx, sy, sw, sh, 0, 0, canvas.width, canvas.height);
          }
        } else {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const fit = Math.min(canvas.width / vw, canvas.height / vh);
          const dw = vw * fit;
          const dh = vh * fit;
          const dx = (canvas.width - dw) / 2;
          const dy = (canvas.height - dh) / 2;
          ctx.drawImage(videoEl, 0, 0, vw, vh, dx, dy, dw, dh);
        }
      }
    };

    drawFrame();

    const startTime = performance.now();
    recordingStartTimeRef.current = startTime;
    lastVisualChangeRef.current = startTime;

    const frameIntervalMs = 1000 / fps;
    let lastDrawTime = startTime;

    const loopDraw = (now: number) => {
      if (!isRecordingRef.current || isStoppingRef.current) return;

      if (now - lastDrawTime >= frameIntervalMs * 0.85) {
        drawFrame();
        lastDrawTime = now;
      }

      // Priority (c): Auto-detect fallback when neither VIDEO_END nor meta video-duration is present
      if (activeMetaDurationRef.current === null && diffCtx && now - lastDiffCheckTime >= 250) {
        lastDiffCheckTime = now;
        diffCtx.drawImage(canvas, 0, 0, diffCanvas.width, diffCanvas.height);
        const currentData = diffCtx.getImageData(
          0,
          0,
          diffCanvas.width,
          diffCanvas.height
        ).data;

        if (prevSampleData) {
          let changedPixels = 0;
          for (let i = 0; i < currentData.length; i += 4) {
            const dr = Math.abs(currentData[i] - prevSampleData[i]);
            const dg = Math.abs(currentData[i + 1] - prevSampleData[i + 1]);
            const db = Math.abs(currentData[i + 2] - prevSampleData[i + 2]);
            if (dr + dg + db > 12) {
              changedPixels++;
              if (changedPixels > 3) break;
            }
          }
          if (changedPixels > 3) {
            lastVisualChangeRef.current = now;
          }
        }
        prevSampleData = new Uint8ClampedArray(currentData);

        const elapsedMs = now - startTime;
        const stillForMs = now - lastVisualChangeRef.current;
        if (
          elapsedMs >= AUTO_DETECT_STILL_MS &&
          stillForMs >= AUTO_DETECT_STILL_MS &&
          iframeAnimsDoneRef.current
        ) {
          stopRecording('auto-detect');
          return;
        }
      }

      drawRafRef.current = requestAnimationFrame(loopDraw);
    };
    drawRafRef.current = requestAnimationFrame(loopDraw);

    const canvasStream = canvas.captureStream(fps);
    canvasStreamRef.current = canvasStream;

    const audioTracks = includeAudio ? displayStream.getAudioTracks() : [];
    const combinedStream = new MediaStream([
      ...canvasStream.getVideoTracks(),
      ...audioTracks,
    ]);

    const mimeType = getSupportedWebmMimeType(audioTracks.length > 0);
    const chunks: Blob[] = [];

    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(combinedStream, {
        mimeType,
        videoBitsPerSecond: fps === 60 ? 12_000_000 : 8_000_000,
      });
    } catch {
      recorder = new MediaRecorder(combinedStream);
    }

    mediaRecorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) {
        chunks.push(event.data);
      }
    };

    recorder.onstop = () => {
      const finalDurationSeconds = Math.max(
        0.1,
        (performance.now() - recordingStartTimeRef.current) / 1000
      );
      const finalReason = stopReasonRef.current;

      cleanupRecordingResources();
      isRecordingRef.current = false;
      isStoppingRef.current = false;
      setIsRecording(false);
      setActiveHtml(null);
      videoEl.srcObject = null;

      if (finalReason === 'safety-limit') {
        setNoticeMessage(
          'Recording stopped automatically because the 10-minute safety limit was reached.'
        );
      }

      if (chunks.length > 0) {
        const blob = new Blob(chunks, { type: recorder.mimeType || 'video/webm' });
        if (recordedResultUrlRef.current) {
          URL.revokeObjectURL(recordedResultUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        recordedResultUrlRef.current = url;
        const filename = `html-to-video-${resolution.key}-${fps}fps.webm`;

        setRecordedResult({
          url,
          filename,
          sizeBytes: blob.size,
          durationSeconds: finalDurationSeconds,
          resolutionLabel: resolution.label,
          fps,
          stopReason: finalReason,
        });
      }
    };

    recorder.start(100);

    // Live elapsed mm:ss counter
    const updateElapsed = (now: number) => {
      if (!isRecordingRef.current) return;
      setElapsedSeconds((now - startTime) / 1000);
      elapsedRafRef.current = requestAnimationFrame(updateElapsed);
    };
    elapsedRafRef.current = requestAnimationFrame(updateElapsed);

    // Priority (b): <meta name="video-duration" content="SECONDS"> + 0.5s buffer
    if (metaDuration !== null) {
      const targetMs = Math.min(
        MAX_RECORDING_SECONDS * 1000,
        (metaDuration + META_DURATION_BUFFER_SECONDS) * 1000
      );
      metaStopTimeoutRef.current = window.setTimeout(() => {
        stopRecording('meta-duration');
      }, targetMs);
    }

    // Priority (d): 10-minute hard safety limit
    safetyStopTimeoutRef.current = window.setTimeout(() => {
      stopRecording('safety-limit');
    }, MAX_RECORDING_SECONDS * 1000);
  }, [
    cleanupRecordingResources,
    code,
    displayMediaSupported,
    fps,
    includeAudio,
    resolution,
    stopRecording,
  ]);

  const handleRecordAgain = useCallback(() => {
    handleDiscardResult();
    void handleStartRecording();
  }, [handleDiscardResult, handleStartRecording]);

  return (
    <div className="min-h-screen bg-[#0B0D12] text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-white/8 bg-[#0B0D12]/95">
        <div className="mx-auto flex max-w-[1400px] items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <h1 className="font-display text-lg font-bold tracking-tight text-slate-50 whitespace-nowrap shrink-0">
            HTML to Video
          </h1>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={() => setIsPromptModalOpen(true)}
              className="hidden sm:inline-flex min-h-[40px] items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-white/6 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="h-3.5 w-3.5" />
              View prompt
            </button>
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {promptCopied ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Copied prompt
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" />
                  Copy AI prompt
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Main Workspace */}
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-5 sm:px-6 sm:py-6">
        {inIframe && (
          <div
            role="region"
            aria-label="Standalone tab notice"
            className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-3 text-amber-100"
          >
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-xs sm:text-sm leading-relaxed">
                This app is currently running inside an embedded frame. Screen recording works best in a standalone tab.
              </p>
            </div>
            <button
              type="button"
              onClick={() => window.open(window.location.href, '_blank')}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/20 px-3.5 py-1.5 text-xs font-semibold text-amber-50 transition-colors hover:bg-amber-500/30 focus-visible:outline-2 focus-visible:outline-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open App in New Tab
            </button>
          </div>
        )}

        {errorMessage && (
          <div
            role="alert"
            className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <p className="text-xs sm:text-sm leading-relaxed">{errorMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label="Dismiss error"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-red-300 hover:bg-red-500/20 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {noticeMessage && !isRecording && (
          <div
            role="status"
            className="mb-5 flex items-start justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-100"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <p className="text-xs sm:text-sm leading-relaxed">{noticeMessage}</p>
            </div>
            <button
              type="button"
              onClick={() => setNoticeMessage(null)}
              aria-label="Dismiss notice"
              className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-amber-300 hover:bg-amber-500/20 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
          {/* Left Column: HTML Code Editor & Recording Settings */}
          <div className="flex flex-col gap-5 lg:col-span-7">
            {/* HTML Input Card */}
            <section className="flex flex-col rounded-xl border border-white/10 bg-[#12151E] p-4 sm:p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-sm font-semibold text-slate-100">
                    HTML Animation Code
                  </h2>
                  <p className="mt-0.5 font-mono text-xs tabular-nums text-slate-400">
                    {lineCount} lines <span aria-hidden="true">·</span> {charCount.toLocaleString()} chars
                    {detectedMetaDuration !== null && (
                      <>
                        {' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span className="text-blue-300">meta video-duration: {detectedMetaDuration}s</span>
                      </>
                    )}
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCode(DEFAULT_SAMPLE_HTML);
                      setErrorMessage(null);
                    }}
                    disabled={isRecording}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <FileCode2 className="h-3.5 w-3.5" />
                    Load sample
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCode('');
                      setErrorMessage(null);
                    }}
                    disabled={!code || isRecording}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Clear
                  </button>
                </div>
              </div>

              <label htmlFor="html-code-input" className="sr-only">
                Paste full HTML code for an animated video
              </label>
              <textarea
                id="html-code-input"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                onKeyDown={handleCodeKeyDown}
                disabled={isRecording}
                spellCheck={false}
                placeholder="Paste complete <!DOCTYPE html> animation code here..."
                className="code-editor min-h-[280px] sm:min-h-[340px] lg:min-h-[380px] w-full resize-y rounded-lg border border-white/8 bg-[#090B0F] p-3.5 font-mono text-xs sm:text-[13px] leading-relaxed text-slate-200 placeholder:text-slate-600 focus:border-blue-500/60 focus:outline-none disabled:opacity-60"
              />
            </section>

            {/* Recording Settings & Start CTA */}
            <section className="rounded-xl border border-white/10 bg-[#12151E] p-4 sm:p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <h2 className="font-display text-sm font-semibold text-slate-100">
                  Capture Settings
                </h2>
                <button
                  type="button"
                  onClick={() => setIsPromptModalOpen(true)}
                  className="sm:hidden text-xs font-medium text-blue-400 hover:text-blue-300 cursor-pointer"
                >
                  View AI prompt
                </button>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {/* Resolution */}
                <div className="sm:col-span-2">
                  <span className="mb-2 block text-xs font-medium text-slate-300">
                    Resolution
                  </span>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {RESOLUTION_PRESETS.map((preset) => {
                      const active = preset.key === resolutionKey;
                      return (
                        <button
                          key={preset.key}
                          type="button"
                          onClick={() => setResolutionKey(preset.key)}
                          disabled={isRecording}
                          className={`flex min-h-[44px] items-center justify-between rounded-lg border px-3.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-blue-400 cursor-pointer ${
                            active
                              ? 'border-blue-500/70 bg-blue-600/18 text-white'
                              : 'border-white/10 bg-[#090B0F] text-slate-300 hover:border-white/20 hover:text-white'
                          }`}
                        >
                          <span className="font-mono text-xs font-semibold tabular-nums whitespace-nowrap">
                            {preset.label}
                          </span>
                          <span className="text-[11px] text-slate-400 whitespace-nowrap ml-2">
                            {preset.aspectLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* FPS */}
                <div>
                  <span className="mb-2 block text-xs font-medium text-slate-300">
                    Frame Rate
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 rounded-lg border border-white/10 bg-[#090B0F] p-1">
                    {([30, 60] as const).map((option) => {
                      const active = fps === option;
                      return (
                        <button
                          key={option}
                          type="button"
                          onClick={() => setFps(option)}
                          disabled={isRecording}
                          className={`min-h-[34px] rounded-md font-mono text-xs font-semibold tabular-nums transition-colors focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer ${
                            active
                              ? 'bg-blue-600 text-white'
                              : 'text-slate-400 hover:text-slate-100'
                          }`}
                        >
                          {option} FPS
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Audio Toggle */}
                <div>
                  <span className="mb-2 block text-xs font-medium text-slate-300">
                    Tab Audio
                  </span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={includeAudio}
                    onClick={() => setIncludeAudio((prev) => !prev)}
                    disabled={isRecording}
                    className={`flex min-h-[42px] w-full items-center justify-between rounded-lg border px-3 py-2 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-blue-400 cursor-pointer ${
                      includeAudio
                        ? 'border-blue-500/50 bg-blue-600/15 text-slate-100'
                        : 'border-white/10 bg-[#090B0F] text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 whitespace-nowrap">
                      {includeAudio ? (
                        <Volume2 className="h-4 w-4 text-blue-400" />
                      ) : (
                        <VolumeX className="h-4 w-4 text-slate-500" />
                      )}
                      {includeAudio ? 'Include audio' : 'Video only'}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400">
                      {includeAudio ? 'ON' : 'OFF'}
                    </span>
                  </button>
                </div>
              </div>

              {/* Pre-popup Share Instructions & Action Footer */}
              <div className="mt-5 border-t border-white/8 pt-4">
                <p
                  className={`mb-3 rounded-lg border px-3 py-2 text-xs leading-relaxed transition-colors ${
                    isAwaitingPermission
                      ? 'border-blue-400/50 bg-blue-500/15 text-blue-100'
                      : 'border-white/8 bg-[#090B0F] text-slate-300'
                  }`}
                >
                  In the popup, open the &apos;Chrome Tab&apos; section, select THIS tab, and click Share.
                </p>

                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <p className="text-xs leading-relaxed text-slate-400">
                    Length is detected automatically via{' '}
                    <span className="font-mono text-slate-300">VIDEO_END</span>,{' '}
                    <span className="font-mono text-slate-300">video-duration</span> meta tag, or animation completion.
                  </p>

                  <button
                    type="button"
                    onClick={handleStartRecording}
                    disabled={isRecording || isAwaitingPermission || !code.trim()}
                    className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-lg bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-45 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Video className="h-4 w-4" />
                    {isAwaitingPermission
                      ? 'Waiting for Share...'
                      : 'Start Recording / Preview'}
                  </button>
                </div>
              </div>

              {!displayMediaSupported && (
                <p className="mt-3 text-xs text-amber-300/90">
                  This browser does not support tab recording. Please use Chrome on a desktop computer.
                </p>
              )}
            </section>
          </div>

          {/* Right Column: Result Panel (after recording) or Preview Stage */}
          <div className="lg:col-span-5">
            {recordedResult && !isRecording ? (
              <ResultPanel
                result={recordedResult}
                onDownload={() =>
                  triggerDownload(recordedResult.url, recordedResult.filename)
                }
                onDiscard={handleDiscardResult}
                onRecordAgain={handleRecordAgain}
              />
            ) : (
              <PreviewStage
                activeHtml={activeHtml}
                previewKey={previewKey}
                resolution={resolution}
                isRecording={isRecording}
                elapsedSeconds={elapsedSeconds}
                metaDurationSeconds={detectedMetaDuration}
                fps={fps}
                captureTargetRef={captureTargetRef}
                iframeRef={iframeRef}
                onIframeLoad={handleIframeLoad}
                onPreviewClick={handlePreview}
                onResetClick={handleReset}
                onStopNow={() => stopRecording('manual')}
              />
            )}
          </div>
        </div>
      </main>

      <PromptModal
        isOpen={isPromptModalOpen}
        promptText={aiPrompt}
        copied={promptCopied}
        onCopy={handleCopyPrompt}
        onClose={() => setIsPromptModalOpen(false)}
      />
    </div>
  );
}
