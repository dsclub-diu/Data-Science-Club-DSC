import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export const initialsOf = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/**
 * Circular photo. The initials show straight away when there is no photo; with a
 * photo they only appear if it fails to load (or takes over 0.6 s), so a
 * working Google photo never flashes the initial first.
 */
export function PersonAvatar({ name, src, className }: { name: string | null | undefined; src: string | null | undefined; className?: string }) {
  return (
    <Avatar className={cn("size-10", className)}>
      {src && <AvatarImage src={src} alt="" referrerPolicy="no-referrer" className="object-cover" />}
      <AvatarFallback delayMs={src ? 600 : undefined} className="font-heading font-semibold">{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}
