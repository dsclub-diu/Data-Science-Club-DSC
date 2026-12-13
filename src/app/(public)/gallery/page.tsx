import { Star } from "lucide-react";
import { BlockCard } from "@/components/gallery/album-card";
import { PhotoGallery } from "@/components/gallery/photo-gallery";
import { getGalleryOverview } from "@/lib/gallery";

export const metadata = {
  title: "Gallery",
  description: "Photos from Data Science Club, DIU workshops, hackathons and meetups.",
};

// Static, refreshed at most every 5 min; edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 300;

export default async function GalleryPage() {
  const res = await getGalleryOverview();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <header className="mb-10 text-center">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">Gallery</p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Moments from the club</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Workshops, hackathons and meetups, newest first.
        </p>
      </header>

      {!res.ok ? (
        <Notice>We couldn&apos;t load the gallery right now. Please try again later.</Notice>
      ) : res.blocks.length === 0 ? (
        <Notice>No photos yet. Photos from our events will appear here.</Notice>
      ) : (
        <div className="space-y-12">
          {res.featured.length > 0 && (
            <section aria-labelledby="featured-h" data-testid="featured">
              <h2 id="featured-h" className="mb-4 flex items-center gap-2 text-2xl font-semibold">
                <Star className="size-5 text-brand-blue" aria-hidden /> Featured
              </h2>
              <PhotoGallery photos={res.featured} albumTitle="Featured" layout="featured" />
            </section>
          )}
          <section aria-labelledby="blocks-h">
            <h2 id="blocks-h" className="mb-4 text-2xl font-semibold">{res.featured.length ? "All photos" : <span className="sr-only">All photos</span>}</h2>
            <ul className="grid gap-6 md:grid-cols-2">
              {res.blocks.map((b, i) => <BlockCard key={`${b.kind}:${b.slug}`} block={b} priority={i === 0 && res.featured.length === 0} />)}
            </ul>
          </section>
        </div>
      )}
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="glass mx-auto max-w-4xl rounded-2xl p-8 text-center text-muted-foreground">{children}</p>;
}
