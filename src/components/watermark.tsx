/** Faint brand mark fixed behind every page. Purely decorative. */
export function Watermark() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-10 bg-center bg-no-repeat"
      style={{
        backgroundImage: "url(/brand/in-data-we-trust.png)",
        backgroundSize: "min(70vw, 720px)",
        opacity: "var(--watermark-opacity)",
      }}
    />
  );
}
