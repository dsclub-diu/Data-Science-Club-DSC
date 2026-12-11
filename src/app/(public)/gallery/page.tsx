import { AlbumCard } from "@/components/gallery/album-card";
import { getAlbums } from "@/lib/gallery";

export const metadata = {
  title: "Gallery",
  description: "Photos from Data Science Club, DIU workshops, hackathons and meetups.",
};

// Static, refreshed at most every 60 s; edits call revalidatePublic() (src/lib/public-cache.ts).
export const revalidate = 60;

export default async function GalleryPage() {
  const res = await getAlbums();

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-12">
      <header className="mb-10 text-center">
        <p className="font-heading text-sm font-medium tracking-widest text-brand-blue uppercase">Gallery</p>
        <h1 className="mt-2 text-4xl font-bold md:text-5xl">Moments from the club</h1>
        <p className="mx-auto mt-3 max-w-xl text-muted-foreground">
          Workshops, hackathons and meetups, one album at a time.
        </p>
      </header>

      {!res.ok ? (
        <Notice>We couldn&apos;t load the gallery right now. Please try again later.</Notice>
      ) : res.albums.length === 0 ? (
        <Notice>No albums yet. Photos from our events will appear here.</Notice>
      ) : (
        <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {res.albums.map((a, i) => <AlbumCard key={a.id} album={a} priority={i < 3} />)}
        </ul>
      )}
    </main>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return <p className="glass mx-auto max-w-4xl rounded-2xl p-8 text-center text-muted-foreground">{children}</p>;
}
