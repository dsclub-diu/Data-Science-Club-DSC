"use server";

import { revalidatePath } from "next/cache";
import { revalidatePublic } from "@/lib/public-cache";
import { assertPermission } from "@/lib/auth";
import { friendlyDbError, type ActionResult } from "@/lib/action-result";
import { albumSchema, dhakaInputToIso, eventSchema, photoSchema, storagePathOf, type AlbumInput, type EventInput, type PhotoInput } from "@/lib/content";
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
  const { starts_local, ends_local, ...rest } = p.data;
  const row = { ...rest, starts_at: dhakaInputToIso(starts_local), ends_at: dhakaInputToIso(ends_local) };
  const supabase = await createClient();
  const { data, error } = await (id ? supabase.from("events").update(row).eq("id", id) : supabase.from("events").insert(row)).select("id");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Event not found." };
  refreshPublic();
  revalidatePath(`/events/${row.slug}`);
  return { ok: true, message: id ? "Event saved." : row.status === "draft" ? "Draft created." : "Event published." };
}

export async function deleteEvent(id: string): Promise<ActionResult> {
  await assertPermission("events.manage");
  const supabase = await createClient();
  const { data, error } = await supabase.from("events").delete().eq("id", id).select("cover_image_url");
  if (error) return fail(error);
  if (!data?.length) return { ok: false, message: "Event not found." };
  const path = data[0].cover_image_url && storagePathOf(data[0].cover_image_url, "event-covers");
  if (path) await supabase.storage.from("event-covers").remove([path]);
  refreshPublic();
  return { ok: true, message: "Event deleted. Albums linked to it are kept." };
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
export async function addPhotos(albumId: string, photos: PhotoInput[]): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const rows = [];
  for (const ph of photos) {
    const p = photoSchema.safeParse(ph);
    if (!p.success) return { ok: false, message: p.error.issues[0]!.message };
    rows.push(p.data);
  }
  const supabase = await createClient();
  const { data: last } = await supabase.from("gallery_photos").select("sort_order").eq("album_id", albumId).order("sort_order", { ascending: false }).limit(1);
  const start = (last?.[0]?.sort_order ?? 0) + 10;
  const { error } = await supabase.from("gallery_photos").insert(rows.map((r, i) => ({ ...r, album_id: albumId, sort_order: start + i * 10 })));
  if (error) return fail(error);
  refreshPublic();
  return { ok: true, message: `Added ${rows.length} photo${rows.length === 1 ? "" : "s"}.` };
}

export async function updatePhoto(id: string, patch: { alt: string; caption: string }): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const alt = patch.alt.trim(), caption = patch.caption.trim();
  if (!alt) return { ok: false, message: "Alt text can't be empty." };
  const supabase = await createClient();
  const { error } = await supabase.from("gallery_photos").update({ alt: alt.slice(0, 300), caption: caption.slice(0, 300) || null }).eq("id", id);
  if (error) return fail(error);
  refreshPublic();
  return { ok: true, message: "Photo saved." };
}

/** Persist a new order: ids in display order. */
export async function reorderPhotos(albumId: string, ids: string[]): Promise<ActionResult> {
  await assertPermission("gallery.manage");
  const supabase = await createClient();
  for (const [i, id] of ids.entries()) {
    const { error } = await supabase.from("gallery_photos").update({ sort_order: (i + 1) * 10 }).eq("id", id).eq("album_id", albumId);
    if (error) return fail(error);
  }
  refreshPublic();
  return { ok: true, message: "Order saved." };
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
