"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef } from "react";

/**
 * next/link (viewport prefetch) plus a full prefetch on hover / touchstart /
 * focus, so dynamic pages (dashboard, admin) are usually loaded before the click
 * lands. Once per link instance.
 */
export function PrefetchLink(props: React.ComponentProps<typeof Link>) {
  const router = useRouter();
  const done = useRef(false);
  const href = typeof props.href === "string" ? props.href : null;
  const warm = () => {
    if (done.current || !href || !href.startsWith("/")) return;
    done.current = true;
    router.prefetch(href);
  };
  return (
    <Link
      {...props}
      onMouseEnter={(e) => { warm(); props.onMouseEnter?.(e); }}
      onTouchStart={(e) => { warm(); props.onTouchStart?.(e); }}
      onFocus={(e) => { warm(); props.onFocus?.(e); }}
    />
  );
}
