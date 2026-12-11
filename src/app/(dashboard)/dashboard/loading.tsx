import { PageSkeleton } from "@/components/page-skeleton";

// Here (not only at the route group) so switching between pages in this section shows
// the skeleton at once; a group-level boundary never re-appears for sibling pages.
export default function Loading() {
  return <PageSkeleton width="max-w-5xl" />;
}
