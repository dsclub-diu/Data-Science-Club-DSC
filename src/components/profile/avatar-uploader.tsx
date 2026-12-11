"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { setAvatar } from "@/app/(dashboard)/dashboard/profile/actions";
import { PersonAvatar } from "@/components/person-avatar";
import { Button } from "@/components/ui/button";
import { AVATAR_MAX_PX } from "@/lib/profile-data";

/** Downscale to fit AVATAR_MAX_PX (centre-cropped square) and encode as JPEG (the ID-card renderer can't read WebP). */
async function resize(file: File): Promise<Blob> {
  const bmp = await createImageBitmap(file);
  const side = Math.min(bmp.width, bmp.height);
  const out = Math.min(side, AVATAR_MAX_PX);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = out;
  const ctx = canvas.getContext("2d")!;
  ctx.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, out, out);
  bmp.close();
  return new Promise<Blob>((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error("encode failed"))), "image/jpeg", 0.88));
}

/** Committee members only (the page decides; set_profile_photo and storage RLS enforce it). */
export function AvatarUploader({ userId, name, url, custom }: { userId: string; name: string | null; url: string | null; custom: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [, start] = useTransition();

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp|heic|heif|gif|avif)$/.test(file.type)) return toast.error("Choose a JPG, PNG or WebP image.");
    if (file.size > 15_000_000) return toast.error("That image is over 15 MB.");
    setBusy(true);
    try {
      const blob = await resize(file);
      const path = `${userId}/${Date.now()}.jpg`;
      const { createClient } = await import("@/lib/supabase/client"); // loaded on first upload
      const supabase = createClient();
      const { error } = await supabase.storage.from("avatars").upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
      if (error) throw new Error(error.message);
      const { data } = supabase.storage.from("avatars").getPublicUrl(path);
      const res = await setAvatar(data.publicUrl);
      if (!res.ok) throw new Error(res.message);
      toast.success(res.message ?? "Photo updated.");
      start(() => router.refresh());
    } catch (e) {
      toast.error(`Upload failed: ${e instanceof Error ? e.message : "please try again"}`);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  };

  return (
    <div className="flex items-center gap-5">
      <PersonAvatar name={name} src={url} className="size-24 text-2xl" />
      <div className="space-y-2">
        <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" id="avatar-file" onChange={(e) => onFile(e.target.files?.[0])} />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" disabled={busy} onClick={() => input.current?.click()}>
            <Camera aria-hidden /> {busy ? "Uploading…" : custom ? "Change photo" : "Upload photo"}
          </Button>
          {custom && (
            <Button type="button" variant="ghost" disabled={busy} onClick={async () => {
              setBusy(true);
              const r = await setAvatar(null);
              setBusy(false);
              if (r.ok) { toast.success(r.message ?? "Removed"); start(() => router.refresh()); } else toast.error(r.message);
            }}>
              <Trash2 aria-hidden /> Use my Google photo
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Square crop, resized to {AVATAR_MAX_PX}px. As a committee member your photo is shown on the committee page, your ID card and club emails.</p>
      </div>
    </div>
  );
}
