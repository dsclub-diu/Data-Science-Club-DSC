/** Client-side control of the fixed site watermark (see components/watermark.tsx). */
export const WATERMARK_ID = "site-watermark";

export type WatermarkState = { on: boolean; t: number; sizeT: number };

/** Drive the watermark directly (no React re-render; called every animation frame). */
export function setWatermark(state: WatermarkState) {
  const el = document.getElementById(WATERMARK_ID);
  if (!el) return;
  el.style.setProperty("--wm-on", state.on ? "1" : "0");
  el.style.setProperty("--wm-t", String(state.t));
  el.style.setProperty("--wm-size-t", String(state.sizeT));
}

/** Back to the default resting watermark (e.g. when leaving the home page). */
export function resetWatermark() {
  const el = document.getElementById(WATERMARK_ID);
  if (!el) return;
  for (const p of ["--wm-on", "--wm-t", "--wm-size-t"]) el.style.removeProperty(p);
}
