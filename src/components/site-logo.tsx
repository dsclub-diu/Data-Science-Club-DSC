import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

/*
 * public/DSC.png is 500×488 with transparent margins; the artwork itself sits in
 * the box x 45–452, y 162–323 (408×162). The image is drawn at its true ratio
 * (never stretched) and the empty margins are cropped with CSS, so the visible
 * logo gets the full 36px (mobile) / 40px (desktop) height. The file is unchanged.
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
      className={cn("relative block h-9 shrink-0 overflow-hidden md:h-10", className)}
      style={{ aspectRatio: `${ART.w} / ${ART.h}` }}
    >
      <Image
        src="/DSC.png"
        alt="Data Science Club DIU"
        width={IMG.w}
        height={IMG.h}
        loading="eager"
        // Whole canvas incl. margins: ≈124 px wide on desktop (40 px art height), ≈111 px on phones.
        sizes="(min-width: 768px) 124px, 111px"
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
