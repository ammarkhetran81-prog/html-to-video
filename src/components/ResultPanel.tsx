import React from 'react';
import { Download, RotateCw, Trash2, AlertTriangle } from 'lucide-react';
import { formatBytes, formatVideoLengthLabel } from '../utils/recorder';

export type StopReason =
  | 'video-end'
  | 'meta-duration'
  | 'auto-detect'
  | 'manual'
  | 'safety-limit'
  | 'stream-ended';

export interface RecordedVideoResult {
  url: string;
  filename: string;
  sizeBytes: number;
  durationSeconds: number;
  resolutionLabel: string;
  fps: 30 | 60;
  stopReason: StopReason;
}

interface ResultPanelProps {
  result: RecordedVideoResult;
  onDownload: () => void;
  onDiscard: () => void;
  onRecordAgain: () => void;
}

const STOP_REASON_LABELS: Record<StopReason, string> = {
  'video-end': 'Stopped automatically on VIDEO_END signal',
  'meta-duration': 'Stopped automatically from video-duration meta tag',
  'auto-detect': 'Stopped automatically after animations and motion finished',
  manual: 'Stopped manually',
  'safety-limit': 'Stopped automatically at the 10-minute safety limit',
  'stream-ended': 'Screen share ended by browser',
};

export const ResultPanel: React.FC<ResultPanelProps> = ({
  result,
  onDownload,
  onDiscard,
  onRecordAgain,
}) => {
  return (
    <section
      className="flex flex-col rounded-xl border border-white/12 bg-[#12151E] p-4 sm:p-5 h-full"
      aria-label="Recorded video result"
    >
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold text-slate-100">
            Recording Ready
          </h2>
          <p className="mt-0.5 text-xs text-slate-300 font-mono tabular-nums">
            Video length: {formatVideoLengthLabel(result.durationSeconds)}{' '}
            <span className="text-slate-500" aria-hidden="true">·</span>{' '}
            <span className="text-slate-400">{result.resolutionLabel}</span>{' '}
            <span className="text-slate-500" aria-hidden="true">·</span>{' '}
            <span className="text-slate-400">{result.fps} FPS</span>{' '}
            <span className="text-slate-500" aria-hidden="true">·</span>{' '}
            <span className="text-slate-400">{formatBytes(result.sizeBytes)}</span>
          </p>
        </div>
      </div>

      {result.stopReason === 'safety-limit' && (
        <div className="mb-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <span>
            Recording reached the 10-minute maximum safety limit and stopped automatically.
          </span>
        </div>
      )}

      {/* Playable final video preview */}
      <div className="relative flex flex-1 min-h-[280px] sm:min-h-[360px] w-full items-center justify-center rounded-lg border border-white/8 bg-[#090B0F] p-3">
        <video
          src={result.url}
          controls
          playsInline
          preload="metadata"
          className="max-h-[460px] w-full rounded bg-black object-contain"
        />
      </div>

      <p className="mt-2.5 text-xs text-slate-400">
        {STOP_REASON_LABELS[result.stopReason]}
      </p>

      {/* Result Actions */}
      <div className="mt-4 flex flex-wrap items-center gap-2.5 border-t border-white/8 pt-4">
        <button
          type="button"
          onClick={onDownload}
          className="inline-flex min-h-[42px] flex-1 sm:flex-initial items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer"
        >
          <Download className="h-4 w-4" />
          Download Video
        </button>

        <button
          type="button"
          onClick={onRecordAgain}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-white/12 bg-white/6 px-3.5 py-2 text-xs font-medium text-slate-100 transition-colors hover:bg-white/12 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer"
        >
          <RotateCw className="h-3.5 w-3.5" />
          Record Again
        </button>

        <button
          type="button"
          onClick={onDiscard}
          className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-red-500/25 bg-red-500/10 px-3.5 py-2 text-xs font-medium text-red-200 transition-colors hover:bg-red-500/20 focus-visible:outline-2 focus-visible:outline-red-400 whitespace-nowrap cursor-pointer"
        >
          <Trash2 className="h-3.5 w-3.5" />
          Cancel / Discard
        </button>
      </div>
    </section>
  );
};
