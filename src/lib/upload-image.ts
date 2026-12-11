"use client";


/**
 * Resize an image in the browser (long edge ≤ maxPx, JPEG) and upload it to a
 * public bucket with the user's session (Storage RLS checks the permission).
 */
export async function uploadImage(file: File, bucket: "gallery" | "event-covers" | "avatars", folder: string, maxPx: number) {
  if (!file.type.startsWith("image/")) throw new Error(`${file.name} isn't an image.`);
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxPx / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width; canvas.height = height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("Couldn't process the image."))), "image/jpeg", 0.86));
  const path = `${folder}/${crypto.randomUUID()}.jpg`;
  // Loaded on first upload, so pages with an uploader don't ship the Supabase client up front.
  const { createClient } = await import("@/lib/supabase/client");
  const supabase = createClient();
  const { error } = await supabase.storage.from(bucket).upload(path, blob, { contentType: "image/jpeg", cacheControl: "31536000", upsert: false });
  if (error) throw new Error(`Upload failed: ${error.message}`);
  return { url: supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl, width, height };
}

/** "IMG_2041-final.jpg" -> "IMG 2041 final" (a starting point for alt text). */
export const altFromName = (name: string) => name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim().slice(0, 300) || "Photo";
