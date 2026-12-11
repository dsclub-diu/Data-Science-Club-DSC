import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";

export const initialsOf = (name: string | null | undefined) =>
  (name ?? "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";

/** Circular photo with an initials fallback. */
export function PersonAvatar({ name, src, className }: { name: string | null | undefined; src: string | null | undefined; className?: string }) {
  return (
    <Avatar className={cn("size-10", className)}>
      {src && <AvatarImage src={src} alt="" referrerPolicy="no-referrer" className="object-cover" />}
      <AvatarFallback className="font-heading font-semibold">{initialsOf(name)}</AvatarFallback>
    </Avatar>
  );
}
