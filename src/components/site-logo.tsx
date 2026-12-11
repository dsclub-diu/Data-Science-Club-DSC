import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/*
 * public/DSC.png is 500×488 with transparent margins; the artwork itself sits in
 * the box x 45–452, y 162–323 (408×162). The image is drawn at its true ratio
 * (never stretched) and the empty margins are cropped with CSS, so the visible
 * logo gets the full 28px (mobile) / 34px (desktop) height. The file is unchanged.
 * If the PNG is ever re-exported trimmed, update these numbers.
 */
const IMG = { w: 500, h: 488 };
const ART = { x: 45, y: 162, w: 408, h: 162 };

/** The club logo linking home. */
export function SiteLogo({ className }: { className?: string }) {
  return (
    <Link
      href="/"
      aria-label="Data Science Club DIU, home"
      className={cn("relative block h-7 shrink-0 overflow-hidden md:h-[34px]", className)}
      style={{ aspectRatio: `${ART.w} / ${ART.h}` }}
    >
      <Image
        src="/DSC.png"
        alt="Data Science Club DIU"
        width={IMG.w}
        height={IMG.h}
        priority
        // Rendered ~86×84 CSS px for the whole canvas on desktop (≈105 px wide incl. margins); 2× screens get 256w.
        sizes="(min-width: 768px) 105px, 86px"
        className="absolute h-auto max-w-none select-none"
        style={{
          width: `${(IMG.w / ART.w) * 100}%`,
          left: `${(-ART.x / ART.w) * 100}%`,
          top: `${(-ART.y / ART.h) * 100}%`,
        }}
        draggable={false}
      />
    </Link>
  );
}
