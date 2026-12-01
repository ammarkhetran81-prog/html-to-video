export interface DisplayMediaExtendedConstraints extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
}

export interface CropTargetApi {
  fromElement(element: Element): Promise<unknown>;
}

export const MAX_RECORDING_SECONDS = 600; // 10-minute safety limit
export const META_DURATION_BUFFER_SECONDS = 0.5;
export const AUTO_DETECT_STILL_MS = 3000;
export const ANIM_STATE_MESSAGE_TYPE = '__HTML_TO_VIDEO_ANIM_STATE__';

export function isDisplayMediaSupported(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.mediaDevices?.getDisplayMedia === 'function' &&
    typeof MediaRecorder !== 'undefined'
  );
}

export function isRunningInIframe(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

export function getSupportedWebmMimeType(hasAudio: boolean): string {
  const candidates = hasAudio
    ? [
        'video/webm;codecs=vp9,opus',
        'video/webm;codecs=vp8,opus',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ]
    : [
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];

  for (const type of candidates) {
    if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return 'video/webm';
}

export function formatElapsedMmSs(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, '0')}:${secs.toFixed(0).padStart(2, '0')}`;
}

export function formatVideoLengthLabel(seconds: number): string {
  const clamped = Math.max(0, seconds);
  const rounded = Math.round(clamped * 10) / 10;
  const display = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
  return `${display} ${rounded === 1 ? 'second' : 'seconds'}`;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function parseMetaVideoDuration(html: string): number | null {
  try {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const metas = Array.from(doc.querySelectorAll('meta'));
    for (const meta of metas) {
      const nameAttr = meta.getAttribute('name')?.trim().toLowerCase();
      if (nameAttr === 'video-duration') {
        const content = meta.getAttribute('content')?.trim() ?? '';
        const parsed = Number.parseFloat(content);
        if (Number.isFinite(parsed) && parsed > 0) {
          return parsed;
        }
      }
    }
  } catch {
    const match = html.match(
      /<meta[^>]+name=["']video-duration["'][^>]+content=["']([^"']+)["'][^>]*>/i
    );
    if (match?.[1]) {
      const parsed = Number.parseFloat(match[1].trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        return parsed;
      }
    }
  }
  return null;
}

export function buildSandboxedSrcDoc(rawHtml: string): string {
  const monitorScript = `
<script>
(function() {
  var TYPE = '${ANIM_STATE_MESSAGE_TYPE}';
  function checkAnims() {
    try {
      var anims = typeof document.getAnimations === 'function' ? document.getAnimations() : [];
      var allDone = anims.length === 0 || anims.every(function(a) {
        return a.playState === 'finished' || a.playState === 'idle';
      });
      window.parent.postMessage({ type: TYPE, allDone: allDone }, '*');
    } catch (e) {}
  }
  window.addEventListener('load', function() {
    setTimeout(checkAnims, 150);
  });
  setInterval(checkAnims, 250);
})();
</script>`;

  if (/<\/body>/i.test(rawHtml)) {
    return rawHtml.replace(/<\/body>/i, `${monitorScript}\n</body>`);
  }
  return `${rawHtml}\n${monitorScript}`;
}

export async function requestCurrentTabStream(): Promise<MediaStream> {
  const preferredOptions: DisplayMediaExtendedConstraints = {
    video: { frameRate: 30 },
    audio: true,
    preferCurrentTab: true,
    selfBrowserSurface: 'include',
    surfaceSwitching: 'exclude',
    systemAudio: 'exclude',
  };

  try {
    return await navigator.mediaDevices.getDisplayMedia(preferredOptions);
  } catch (err) {
    if (err instanceof TypeError) {
      return await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
    }
    throw err;
  }
}
