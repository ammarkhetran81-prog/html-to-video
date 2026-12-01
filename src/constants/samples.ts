export type ResolutionKey = '1080x1920' | '1920x1080' | '1080x1080';

export interface ResolutionPreset {
  key: ResolutionKey;
  label: string;
  aspectLabel: string;
  width: number;
  height: number;
}

export const RESOLUTION_PRESETS: ResolutionPreset[] = [
  {
    key: '1080x1920',
    label: '1080×1920',
    aspectLabel: '9:16 Vertical',
    width: 1080,
    height: 1920,
  },
  {
    key: '1920x1080',
    label: '1920×1080',
    aspectLabel: '16:9 Landscape',
    width: 1920,
    height: 1080,
  },
  {
    key: '1080x1080',
    label: '1080×1080',
    aspectLabel: '1:1 Square',
    width: 1080,
    height: 1080,
  },
];

export function getResolutionPreset(key: ResolutionKey): ResolutionPreset {
  return RESOLUTION_PRESETS.find((r) => r.key === key) ?? RESOLUTION_PRESETS[0];
}

export function buildAiPrompt(): string {
  return `Create a complete, self-contained single-file HTML5 animated video with these exact technical requirements:

1. Canvas & Stage Size:
   - Use a fixed canvas/stage size of 1080x1920 (vertical 9:16) unless I explicitly ask for another resolution.
   - Set html, body { margin: 0; padding: 0; width: 100%; height: 100%; overflow: hidden; } so the scene fills the viewport edge-to-edge with zero scrollbars.

2. Duration Metadata:
   - Include <meta name="video-duration" content="TOTAL_SECONDS"> inside the <head>, replacing TOTAL_SECONDS with the exact total runtime of the animation in seconds (for example, content="12").

3. Playback & Lifecycle:
   - Play automatically immediately on page load (t = 0) with no "Play" button or user interaction required.
   - Do NOT loop and do NOT restart after finishing; hold cleanly on the final frame once complete.
   - Call window.parent.postMessage({type:'VIDEO_END'}, '*') exactly once when the last scene finishes.

4. Self-Contained Inline Code Only:
   - Use only inline CSS and inline JavaScript inside a single <!DOCTYPE html> file.
   - Do not use any external files, CDN libraries, external fonts, or external image/audio URLs.

Respond with only the complete HTML code inside a single code block.`;
}

export const DEFAULT_SAMPLE_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="video-duration" content="6" />
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    html, body {
      width: 100%;
      height: 100%;
      overflow: hidden;
      background: #07090f;
      color: #f8fafc;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    canvas {
      position: fixed;
      inset: 0;
      width: 100%;
      height: 100%;
      display: block;
    }
    .stage {
      position: relative;
      z-index: 2;
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 7vmin;
    }
    .top-row {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 2.2vmin;
      letter-spacing: 0.14em;
      text-transform: uppercase;
      color: rgba(226, 232, 240, 0.72);
      opacity: 0;
      animation: fadeDown 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.1s forwards;
    }
    .headline-wrap {
      max-width: 86%;
    }
    .kicker {
      font-size: 2.4vmin;
      font-weight: 600;
      letter-spacing: 0.12em;
      text-transform: uppercase;
      color: #60a5fa;
      margin-bottom: 2.2vmin;
      opacity: 0;
      animation: fadeUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) 0.3s forwards;
    }
    h1 {
      font-size: 8.8vmin;
      line-height: 1.0;
      font-weight: 700;
      letter-spacing: -0.03em;
      opacity: 0;
      animation: fadeUp 0.9s cubic-bezier(0.16, 1, 0.3, 1) 0.55s forwards;
    }
    .accent-line {
      width: 0;
      height: 0.55vmin;
      background: linear-gradient(90deg, #3b82f6, #38bdf8);
      margin-top: 3.5vmin;
      border-radius: 999px;
      animation: growLine 1s cubic-bezier(0.16, 1, 0.3, 1) 0.9s forwards;
    }
    .bottom-row {
      display: flex;
      justify-content: space-between;
      align-items: flex-end;
      font-size: 2.3vmin;
      color: rgba(226, 232, 240, 0.75);
      opacity: 0;
      animation: fadeUp 0.8s cubic-bezier(0.16, 1, 0.3, 1) 1.15s forwards;
    }
    .counter {
      font-variant-numeric: tabular-nums;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      color: #93c5fd;
    }
    @keyframes fadeUp {
      from { opacity: 0; transform: translateY(3.5vmin); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes fadeDown {
      from { opacity: 0; transform: translateY(-2vmin); }
      to { opacity: 1; transform: translateY(0); }
    }
    @keyframes growLine {
      from { width: 0; }
      to { width: 28vmin; }
    }
  </style>
</head>
<body>
  <canvas id="bg"></canvas>
  <div class="stage">
    <div class="top-row">
      <span>Motion Study 01</span>
      <span class="counter" id="clock">0.00s / 6.00s</span>
    </div>
    <div class="headline-wrap">
      <div class="kicker">Pure HTML &amp; Canvas</div>
      <h1>Frame-accurate motion for every screen.</h1>
      <div class="accent-line"></div>
    </div>
    <div class="bottom-row">
      <span>Auto-stop enabled</span>
      <span>6.0s Sequence</span>
    </div>
  </div>

  <script>
    const TOTAL_DURATION = 6.0;
    const canvas = document.getElementById('bg');
    const ctx = canvas.getContext('2d');
    const clockEl = document.getElementById('clock');

    function resize() {
      canvas.width = window.innerWidth * window.devicePixelRatio;
      canvas.height = window.innerHeight * window.devicePixelRatio;
    }
    resize();
    window.addEventListener('resize', resize);

    const start = performance.now();
    let ended = false;

    const rings = Array.from({ length: 7 }, (_, i) => ({
      radiusFactor: 0.14 + i * 0.085,
      speed: (i % 2 === 0 ? 1 : -1) * (0.2 + i * 0.06),
      dash: 40 + i * 18,
      gap: 24 + i * 12,
      alpha: 0.28 - i * 0.025
    }));

    function draw(now) {
      const elapsed = Math.min(TOTAL_DURATION, (now - start) / 1000);
      clockEl.textContent = elapsed.toFixed(2) + 's / ' + TOTAL_DURATION.toFixed(2) + 's';

      const w = canvas.width;
      const h = canvas.height;
      const minDim = Math.min(w, h);

      ctx.fillStyle = '#07090f';
      ctx.fillRect(0, 0, w, h);

      const cx = w * 0.62 + Math.sin(elapsed * 0.7) * minDim * 0.04;
      const cy = h * 0.48 + Math.cos(elapsed * 0.6) * minDim * 0.04;

      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, minDim * 0.65);
      glow.addColorStop(0, 'rgba(37, 99, 235, 0.34)');
      glow.addColorStop(0.5, 'rgba(14, 165, 233, 0.12)');
      glow.addColorStop(1, 'rgba(7, 9, 15, 0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, w, h);

      ctx.save();
      ctx.translate(cx, cy);
      for (const ring of rings) {
        ctx.save();
        ctx.rotate(elapsed * ring.speed);
        ctx.beginPath();
        ctx.setLineDash([ring.dash, ring.gap]);
        ctx.arc(0, 0, minDim * ring.radiusFactor, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(147, 197, 253, ' + ring.alpha + ')';
        ctx.lineWidth = Math.max(1.5, minDim * 0.0025);
        ctx.stroke();
        ctx.restore();
      }
      ctx.restore();

      if (elapsed < TOTAL_DURATION) {
        requestAnimationFrame(draw);
      } else if (!ended) {
        ended = true;
        window.parent.postMessage({ type: 'VIDEO_END' }, '*');
      }
    }
    requestAnimationFrame(draw);
  </script>
</body>
</html>`;
