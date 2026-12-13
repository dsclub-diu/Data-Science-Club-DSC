"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { albumSchema, eventSchema, photoSchema, storagePathOf, type AlbumInput, type EventInput, type PhotoInput } from "@/lib/content";
import { createClient } from "@/lib/supabase/server";

/** All writes use the caller's session: RLS (events.manage / gallery.manage) is the real check. */
const refreshPublic = () => {
  revalidatePublic("events", "gallery", "home");
  for (const p of ["/", "/events", "/gallery", "/admin/content"]) revalidatePath(p, p === "/" ? "layout" : "page");
};
const fail = (error: { code?: string; message: string }): ActionResult =>
  ({ ok: false, message: error.code === "23505" ? "That slug is already used. Pick another." : friendlyDbError(error) });

// ---------- events
export async function saveEvent(id: string | null, input: EventInput): Promise<ActionResult> {
  await assertPermission("events.manage");
  const p = eventSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const row = p.data;
  const supabase = await createClient();
  const { data, error } = await (id ? supabase.from("events").update(row).eq("id", id) : supabase.from("events").insert(row)).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Event not found." };
  refreshPublic();
  revalidatePath(`/events/${row.slug}`);
  const message = row.status === "draft" ? (id ? "Saved as draft." : "Draft created.") : row.status === "published" ? "Event published." : "Event saved.";
  return { ok: true, message };
}

export async function deleteEvent(id: string): Promise<ActionResult> {
  await assertPermission("events.manage");
  const supabase = await createClient();
  // The event's own photos go with it (DB trigger, migration 028); here we only remove their files.
  // Photos that are also in an album stay there (the FK clears their event).
  const { data: own } = await supabase.from("gallery_photos").select("id, image_url").eq("event_id", id).is("album_id", null);
  const { data, error } = await supabase.from("events").delete().eq("id", id).select("cover_image_url");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Event not found." };
  const path = data[0].cover_image_url && storagePathOf(data[0].cover_image_url, "event-covers");
  if (path) await supabase.storage.from("event-covers").remove([path]);
  if (own?.length) {
    const files = own.map((p) => storagePathOf(p.image_url, "gallery")).filter((x): x is string => !!x);
    if (files.length) await supabase.storage.from("gallery").remove(files);
  }
  refreshPublic();
  return { ok: true, message: own?.length ? "Event and its photos deleted. Albums linked to it are kept." : "Event deleted. Albums linked to it are kept." };
}

// ---------- albums
export async function saveAlbum(id: string | null, input: AlbumInput): Promise<ActionResult & { id?: string }> {
  await assertPermission("gallery.manage");
  const p = albumSchema.safeParse(input);
  if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
  const supabase = await createClient();
  const { data, error } = await (id ? supabase.from("gallery_albums").update(p.data).eq("id", id) : supabase.from("gallery_albums").insert(p.data)).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Album not found." };
  // An album's photos belong to its event (gallery block + event page), so they follow a change of event.
  if (id) {
    const { error: e2 } = await supabase.from("gallery_photos").update({ event_id: p.data.event_id }).eq("album_id", id);
    if (e2) return fail(e2);
  }
  refreshPublic();
  return { ok: true, id: data[0].id, message: id ? "Album saved." : "Album created. Now add photos." };
}

export async function deleteAlbum(id: string): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const supabase = await createClient();
  const { data: photos } = await supabase.from("gallery_photos").select("image_url").eq("album_id", id);
  const { data, error } = await supabase.from("gallery_albums").delete().eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Album not found." };
  const paths = (photos ?? []).map((ph) => storagePathOf(ph.image_url, "gallery")).filter((x): x is string => !!x);
  if (paths.length) await supabase.storage.from("gallery").remove(paths);
  refreshPublic();
  return { ok: true, message: "Album and its photos deleted." };
}

// ---------- photos
/** Where photos live: an album, an event, "general" (neither), or the Featured list (general photos that are featured). */
export type PhotoTarget = { kind: "album"; id: string } | { kind: "event"; id: string } | { kind: "general" } | { kind: "featured" };
const DATE = /^\d{4}-\d{2}-\d{2}$/;

type Sb = Awaited<ReturnType<typeof createClient>>;
/** Scope a gallery_photos query to a target's photos (PostgREST filters add to the builder in place). */
type Filters = { eq(c: string, v: string): unknown; is(c: string, v: null): unknown; not(c: string, op: string, v: null): unknown };
function scope<Q extends Filters>(q: Q, t: PhotoTarget): Q {
  if (t.kind === "album") q.eq("album_id", t.id);
  else if (t.kind === "event") q.eq("event_id", t.id);
  else if (t.kind === "general") { q.is("album_id", null); q.is("event_id", null); }
  else q.not("featured_order", "is", null);
  return q;
}
async function nextOrder(supabase: Sb, t: PhotoTarget) {
  const col = t.kind === "featured" ? "featured_order" : "sort_order";
  const q = supabase.from("gallery_photos").select("sort_order, featured_order");
  scope(q, t);
  const { data } = await q.order(col, { ascending: false, nullsFirst: false }).limit(1);
  const row = data?.[0] as { sort_order: number; featured_order: number | null } | undefined;
  return (row?.[col] ?? 0) + 10;
}

export async function addPhotos(target: PhotoTarget, photos: PhotoInput[]): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const rows = [];
  for (const ph of photos) {
    const p = photoSchema.safeParse(ph);
    if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
    rows.push(p.data);
  }
  const supabase = await createClient();
  const start = await nextOrder(supabase, target);
  const { error } = await supabase.from("gallery_photos").insert(rows.map((r, i) => ({
    ...r,
    ...(target.kind === "album" ? { album_id: target.id } : target.kind === "event" ? { event_id: target.id } : {}),
    ...(target.kind === "featured" ? { featured_order: start + i * 10 } : { sort_order: start + i * 10 }),
  })));
  if (error) return fail(error);
  refreshPublic();
  return { ok: true, message: `Added ${rows.length} photo${rows.length === 1 ? "" : "s"}.` };
}

export async function updatePhoto(id: string, patch: { alt: string; caption: string; taken_on?: string }): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const alt = patch.alt.trim(), caption = patch.caption.trim();
  if (!alt) return { ok: false, message: "Alt text can't be empty." };
  if (patch.taken_on !== undefined && !DATE.test(patch.taken_on)) return { ok: false, message: "Pick the date the photo was taken." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("gallery_photos")
    .update({ alt: alt.slice(0, 300), caption: caption.slice(0, 300) || null, ...(patch.taken_on ? { taken_on: patch.taken_on } : {}) })
    .eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Photo not found." };
  refreshPublic();
  return { ok: true, message: "Photo saved." };
}

/** Persist a new order: ids in display order (sort_order within the target; featured_order for Featured). */
export async function reorderPhotos(target: PhotoTarget, ids: string[]): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const supabase = await createClient();
  for (const [i, id] of ids.entries()) {
    const n = (i + 1) * 10;
    const { error } = await scope(supabase.from("gallery_photos").update(target.kind === "featured" ? { featured_order: n } : { sort_order: n }).eq("id", id), target);
    if (error) return fail(error);
  }
  refreshPublic();
  return { ok: true, message: "Order saved." };
}

/** Add any photo to the end of Featured, or take it off. */
export async function setFeatured(id: string, on: boolean): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const supabase = await createClient();
  const featured_order = on ? await nextOrder(supabase, { kind: "featured" }) : null;
  const { data, error } = await supabase.from("gallery_photos").update({ featured_order }).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Photo not found." };
  refreshPublic();
  return { ok: true, message: on ? "Added to Featured." : "Removed from Featured." };
}

export async function deletePhoto(id: string): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("gallery_photos").delete().eq("id", id).select("image_url");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Photo not found." };
  const path = storagePathOf(data[0].image_url, "gallery");
  if (path) await supabase.storage.from("gallery").remove([path]);
  refreshPublic();
  return { ok: true, message: "Photo deleted." };
}

// ---------- home text blocks
export async function saveHomeBlock(id: string, input: { title: string; body: string }): Promise<ActionResult> {
  await assertPermission("events.manage");
  const title = input.title.trim(), body = input.body.trim();
  if (!title) return { ok: false, message: "Add a heading." };
  const supabase = await createClient();
  const { data, error } = await supabase.from("home_blocks").update({ title: title.slice(0, 120), body: body.slice(0, 4000) }).eq("id", id).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Block not found." };
  revalidatePublic("home");
  revalidatePath("/");
  return { ok: true, message: "Home page updated." };
}
