import React, { useEffect } from 'react';
import { Check, Copy, X } from 'lucide-react';

interface PromptModalProps {
  isOpen: boolean;
  promptText: string;
  copied: boolean;
  onCopy: () => void;
  onClose: () => void;
}

export const PromptModal: React.FC<PromptModalProps> = ({
  isOpen,
  promptText,
  copied,
  onCopy,
  onClose,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="ai-prompt-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl rounded-xl border border-white/12 bg-[#12151E] p-5 sm:p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2
              id="ai-prompt-modal-title"
              className="font-display text-base font-semibold text-slate-100"
            >
              AI Generation Prompt
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Give this prompt to any AI assistant to generate compatible single-file HTML animations.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close prompt dialog"
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-300 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-2 focus-visible:outline-blue-400 cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <pre className="mt-4 max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg border border-white/8 bg-[#090B0F] p-4 font-mono text-xs leading-relaxed text-slate-300">
          {promptText}
        </pre>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] rounded-lg border border-white/12 bg-white/5 px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-white/10 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer"
          >
            Close
          </button>
          <button
            type="button"
            onClick={onCopy}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-blue-500 focus-visible:outline-2 focus-visible:outline-blue-400 whitespace-nowrap cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="h-3.5 w-3.5" />
                Copied
              </>
            ) : (
              <>
                <Copy className="h-3.5 w-3.5" />
                Copy AI Prompt
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
};
