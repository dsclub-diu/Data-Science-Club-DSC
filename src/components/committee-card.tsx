import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { cn } from "@/lib/utils";
import type { CommitteeMember } from "@/lib/committee";

function initials(name: string | null) {
  if (!name) return "?";
  return name
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
}

export function CommitteeCard({ member, featured = false }: { member: CommitteeMember; featured?: boolean }) {
  const meta = [member.department, member.batch && `Batch ${member.batch}`].filter(Boolean).join(" · ");
  return (
    <li
      className={cn(
        "glass flex flex-col items-center rounded-2xl text-center",
        featured ? "w-64 p-7" : "w-[calc(50%-0.625rem)] p-4 sm:w-52 sm:p-5",
      )}
    >
      <Avatar className={cn("ring-2 ring-brand-green/60", featured ? "size-24" : "size-14 sm:size-16")}>
        {member.avatar_url && (
          <AvatarImage src={member.avatar_url} alt="" referrerPolicy="no-referrer" />
        )}
        <AvatarFallback className={cn("font-heading font-semibold", featured ? "text-2xl" : "text-lg")}>
          {initials(member.full_name)}
        </AvatarFallback>
      </Avatar>
      <h3 className={cn("mt-4 font-semibold", featured ? "text-xl" : "text-base")}>
        {member.full_name ?? "Committee member"}
      </h3>
      <p className={cn("font-heading font-medium text-brand-green-ink", featured ? "text-base" : "text-sm")}>
        {member.position_name}
      </p>
      {meta && <p className="mt-1 text-xs text-muted-foreground">{meta}</p>}
    </li>
  );
}
