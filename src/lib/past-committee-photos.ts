import "server-only";
import { randomUUID } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/server";

/**
 * Photos of a dismissed committee (migration 032): copied to
 * avatars/past-committees/<folder>/, where only the secret key can write, so a
 * later profile change or a dead Google link can't alter the past committee.
 */
const MAX_BYTES = 2 * 1024 * 1024; // the avatars bucket limit
const FOLDER = "past-committees";

function imageType(b: Buffer): { ext: string; mime: string } | null {
  if (b.length > 12 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.length > 12 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b.length > 12 && b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

async function download(url: string): Promise<Buffer> {
  const own = url.startsWith(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/`);
  const u = new URL(url);
  // Linked photos can point anywhere: https, a real domain and no redirects, so the server can't be sent to a private address by a link.
  if (!own && (u.protocol !== "https:" || u.port || !/^[a-z0-9.-]+\.[a-z]{2,}$/i.test(u.hostname))) throw new Error("not a public https address");
  // Google serves small thumbnails by default.
  if (u.hostname === "lh3.googleusercontent.com") url = url.replace(/=s\d+(-c)?$/, "=s512-c");
  const res = await fetch(url, { redirect: own ? "follow" : "error", cache: "no-store", signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (Number(res.headers.get("content-length") ?? 0) > MAX_BYTES) throw new Error("larger than 2 MB");
  const bytes = Buffer.from(await res.arrayBuffer());
  if (bytes.length > MAX_BYTES) throw new Error("larger than 2 MB");
  return bytes;
}

export type PhotoCopies = { photos: Record<string, string>; paths: string[]; failed: string[] };

/** Copy each person's photo. Never throws; names whose photo couldn't be copied are in `failed`. */
export async function copyCommitteePhotos(people: { term_id: string; full_name: string | null; avatar_url: string | null }[]): Promise<PhotoCopies> {
  const admin = createAdminClient();
  const folder = `${FOLDER}/${randomUUID()}`;
  const out: PhotoCopies = { photos: {}, paths: [], failed: [] };
  const todo = people.filter((p) => p.avatar_url);
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const p = todo[next++]!;
      try {
        const bytes = await download(p.avatar_url!);
        const type = imageType(bytes);
        if (!type) throw new Error("not a JPEG, PNG or WebP image");
        const path = `${folder}/${p.term_id}.${type.ext}`;
        const { error } = await admin.storage.from("avatars").upload(path, bytes, { contentType: type.mime, cacheControl: "31536000", upsert: false });
        if (error) throw new Error(error.message);
        out.paths.push(path);
        out.photos[p.term_id] = admin.storage.from("avatars").getPublicUrl(path).data.publicUrl;
      } catch (e) {
        console.error("[past-committee] photo copy failed:", e instanceof Error ? e.message : e);
        out.failed.push(p.full_name ?? "Unnamed");
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(6, todo.length) }, worker));
  return out;
}

/** Remove copies that are no longer needed (failed dismissal, restored committee). Never throws. */
export async function removeCommitteePhotos(pathsOrUrls: string[]): Promise<void> {
  const paths = pathsOrUrls.map((p) => p.slice(p.indexOf(`${FOLDER}/`))).filter((p) => p.startsWith(`${FOLDER}/`));
  if (!paths.length) return;
  const { error } = await createAdminClient().storage.from("avatars").remove(paths);
  if (error) console.error("[past-committee] photo cleanup failed:", error.message);
}
