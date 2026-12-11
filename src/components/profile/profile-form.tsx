"use client";

import { useId, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Eye, Save } from "lucide-react";
import { toast } from "sonner";
import { updateProfile } from "@/app/(dashboard)/dashboard/profile/actions";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { INTERESTS } from "@/lib/membership";
import { VISIBILITY, profileSchema, type ProfileData, type ProfileInput } from "@/lib/profile";

const input =
  "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive";

export function ProfileForm({ initial, isMember }: { initial: ProfileInput; isMember: boolean }) {
  const uid = useId();
  const router = useRouter();
  const [pending, start] = useTransition();
  const { register, control, handleSubmit, formState: { errors, isDirty } } = useForm<ProfileInput, unknown, ProfileData>({
    resolver: zodResolver(profileSchema),
    defaultValues: initial,
    mode: "onTouched",
  });
  const onSubmit = handleSubmit((data) =>
    start(async () => {
      const r = await updateProfile(data);
      if (r.ok) { toast.success(r.message ?? "Saved"); router.refresh(); } else toast.error(r.message);
    }),
  );
  const err = (k: keyof ProfileInput) => errors[k]?.message as string | undefined;

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-8">
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id={`${uid}-name`} label="Full name" error={err("full_name")}>
          <input id={`${uid}-name`} autoComplete="name" maxLength={100} className={input} aria-invalid={!!err("full_name")} {...register("full_name")} />
        </Field>
        <Field id={`${uid}-phone`} label="Mobile number" hint="Optional. Private unless you show it below." error={err("phone")}>
          <input id={`${uid}-phone`} type="tel" inputMode="tel" maxLength={20} placeholder="01712345678" className={input} aria-invalid={!!err("phone")} {...register("phone")} />
        </Field>
        {isMember && (
          <Field id={`${uid}-link`} label="GitHub or LinkedIn" error={err("github_linkedin")}>
            <input id={`${uid}-link`} type="url" maxLength={300} placeholder="https://github.com/you" className={input} aria-invalid={!!err("github_linkedin")} {...register("github_linkedin")} />
          </Field>
        )}
      </div>

      {isMember && (
        <fieldset>
          <legend className="text-sm font-medium">Interests</legend>
          <div className="mt-2 flex flex-wrap gap-2">
            {INTERESTS.map((i) => (
              <label key={i.value} className="cursor-pointer">
                <input type="checkbox" value={i.value} className="peer sr-only" {...register("interests")} />
                <span className="inline-block rounded-full border border-input px-3 py-1.5 text-sm transition-colors peer-checked:border-brand-blue peer-checked:bg-brand-blue/10 peer-checked:text-brand-blue peer-focus-visible:ring-3 peer-focus-visible:ring-ring/40 hover:border-brand-blue/50">
                  {i.label}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset className="rounded-xl border border-border/60 p-4 sm:p-5">
        <legend className="flex items-center gap-2 px-1 text-sm font-semibold"><Eye className="size-4" aria-hidden /> Public profile</legend>
        <p className="text-sm text-muted-foreground">
          If you hold a committee position, your name, photo and position are always public. Choose what else people can see.
        </p>
        <ul className="mt-4 divide-y divide-border/60">
          {VISIBILITY.map((v) => (
            <li key={v.key} className="flex items-center justify-between gap-4 py-3">
              <label htmlFor={`${uid}-${v.key}`} className="text-sm">
                <span className="font-medium">{v.label}</span>
                <span className="block text-xs text-muted-foreground">{v.hint}</span>
              </label>
              <Controller control={control} name={v.key} render={({ field }) => (
                <Switch id={`${uid}-${v.key}`} checked={field.value} onCheckedChange={field.onChange} />
              )} />
            </li>
          ))}
        </ul>
      </fieldset>

      <div className="flex items-center justify-between gap-4 rounded-xl border border-border/60 p-4 sm:p-5">
        <label htmlFor={`${uid}-optout`} className="text-sm">
          <span className="font-medium">Stop club emails</span>
          <span className="block text-xs text-muted-foreground">No announcements or newsletters. You still get emails about your own membership and ID card.</span>
        </label>
        <Controller control={control} name="email_opt_out" render={({ field }) => (
          <Switch id={`${uid}-optout`} checked={field.value} onCheckedChange={field.onChange} />
        )} />
      </div>

      <Button type="submit" loading={pending} disabled={!isDirty}>{!pending && <Save aria-hidden />} {pending ? "Saving…" : "Save changes"}</Button>
    </form>
  );
}

function Field({ id, label, hint, error, children }: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
