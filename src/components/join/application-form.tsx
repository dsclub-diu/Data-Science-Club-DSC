"use client";

import { useId, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useForm, type FieldPath } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Check, Copy, Send, Wallet } from "lucide-react";
import { toast } from "sonner";
import { submitApplication } from "@/app/(public)/join/actions";
import { Button } from "@/components/ui/button";
import {
  DEPARTMENTS,
  INTERESTS,
  applicationSchema,
  type ApplicationData,
  type ApplicationInput,
} from "@/lib/membership";

const input =
  "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive aria-invalid:ring-destructive/30";

export type BkashInfo = { fee: number; number: string; accountName: string };

export function ApplicationForm({ initial, bkash }: { initial: ApplicationInput; bkash: BkashInfo }) {
  const router = useRouter();
  const uid = useId();
  const [formError, setFormError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<ApplicationInput, unknown, ApplicationData>({
    resolver: zodResolver(applicationSchema),
    defaultValues: initial,
    mode: "onTouched",
  });

  const id = (f: FieldPath<ApplicationInput>) => `${uid}-${f}`;
  const msg = (f: keyof ApplicationInput) => errors[f]?.message as string | undefined;
  const aria = (f: keyof ApplicationInput) =>
    msg(f) ? { "aria-invalid": true as const, "aria-describedby": `${id(f)}-error` } : {};

  const onSubmit = handleSubmit((data) => {
    setFormError(null);
    start(async () => {
      // The action re-validates with the same schema (its transforms are idempotent).
      const res = await submitApplication(data);
      if (res.ok) {
        toast.success("Application submitted", { description: "We'll verify your payment and review it soon." });
        router.push("/dashboard");
        router.refresh();
        return;
      }
      setFormError(res.message);
      for (const [k, v] of Object.entries(res.errors ?? {})) setError(k as keyof ApplicationInput, { message: v });
      toast.error(res.message);
    });
  });

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5">
      {formError && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
          {formError}
        </p>
      )}

      <Field label="Full name" htmlFor={id("full_name")} error={msg("full_name")}>
        <input id={id("full_name")} autoComplete="name" maxLength={100} className={input} {...register("full_name")} {...aria("full_name")} />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Student ID" htmlFor={id("student_id")} error={msg("student_id")}>
          <input id={id("student_id")} inputMode="numeric" maxLength={20} placeholder="221-15-1234" className={input} {...register("student_id")} {...aria("student_id")} />
        </Field>
        <Field label="Email" htmlFor={id("university_email")} error={msg("university_email")}>
          <input id={id("university_email")} type="email" autoComplete="email" maxLength={254} placeholder="you@example.com" className={input} {...register("university_email")} {...aria("university_email")} />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Department" htmlFor={id("department")} error={msg("department")}>
          <input id={id("department")} list={`${uid}-departments`} maxLength={60} placeholder="CSE" className={input} {...register("department")} {...aria("department")} />
          <datalist id={`${uid}-departments`}>
            {DEPARTMENTS.map((d) => <option key={d} value={d} />)}
          </datalist>
        </Field>
        <Field label="Batch" htmlFor={id("batch")} error={msg("batch")}>
          <input id={id("batch")} inputMode="numeric" maxLength={3} placeholder="61" className={input} {...register("batch")} {...aria("batch")} />
        </Field>
        <Field label="Expected graduation" htmlFor={id("expected_graduation")} error={msg("expected_graduation")}
          hint="After this month you move to Alumni automatically.">
          <input id={id("expected_graduation")} type="month" className={input} {...register("expected_graduation")} {...aria("expected_graduation")} />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Mobile number" hint="Optional. Only the executive committee can see it." htmlFor={id("phone")} error={msg("phone")}>
          <input id={id("phone")} type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="01712345678" className={input} {...register("phone")} {...aria("phone")} />
        </Field>
        <Field label="GitHub or LinkedIn" hint="Optional." htmlFor={id("github_linkedin")} error={msg("github_linkedin")}>
          <input id={id("github_linkedin")} type="url" inputMode="url" maxLength={300} placeholder="https://github.com/you" className={input} {...register("github_linkedin")} {...aria("github_linkedin")} />
        </Field>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">What are you interested in? <span className="font-normal text-muted-foreground">(optional)</span></legend>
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

      <BkashBox bkash={bkash} />

      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="Your bKash number" htmlFor={id("bkash_number")} error={msg("bkash_number")}>
          <input id={id("bkash_number")} type="tel" inputMode="tel" maxLength={20} placeholder="01712345678" className={input} {...register("bkash_number")} {...aria("bkash_number")} />
        </Field>
        <Field label="Transaction ID (TrxID)" htmlFor={id("bkash_trxid")} error={msg("bkash_trxid")}>
          <input id={id("bkash_trxid")} maxLength={12} autoCapitalize="characters" spellCheck={false} placeholder="9F7A2B3C4D" className={`${input} font-mono uppercase`} {...register("bkash_trxid")} {...aria("bkash_trxid")} />
        </Field>
        <Field label="Amount sent (৳)" htmlFor={id("fee_amount")} error={msg("fee_amount")}>
          <input id={id("fee_amount")} type="number" inputMode="numeric" min={1} step={1} className={input} {...register("fee_amount")} {...aria("fee_amount")} />
        </Field>
      </div>

      <div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand-blue)]" {...register("consent")} {...aria("consent")} />
          <span>
            I agree that the club stores these details to manage my membership and ID card. Only the executive committee
            can see my student ID, phone and payment details; I choose what appears publicly from my profile.
          </span>
        </label>
        {msg("consent") && <p id={`${id("consent")}-error`} className="mt-1 text-sm text-destructive">{msg("consent")}</p>}
      </div>

      <Button type="submit" size="lg" loading={pending} className="w-full sm:w-auto">
        {!pending && <Send aria-hidden />} {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}

function BkashBox({ bkash }: { bkash: BkashInfo }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(bkash.number);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      toast.error("Couldn't copy. Please type the number.");
    }
  };
  return (
    <section aria-labelledby="bkash-heading" className="rounded-xl border border-brand-blue/30 bg-brand-blue/5 p-4 sm:p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id="bkash-heading" className="flex items-center gap-2 font-semibold">
          <Wallet className="size-4 text-brand-blue" aria-hidden /> Membership fee: ৳{bkash.fee}
        </h3>
        <div className="flex items-center gap-2">
          <span className="font-mono text-lg font-semibold tracking-wide">{bkash.number}</span>
          <Button type="button" variant="outline" size="sm" onClick={copy} aria-label="Copy bKash number">
            {copied ? <Check aria-hidden /> : <Copy aria-hidden />} {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>
      <p className="mt-1 text-xs text-muted-foreground">bKash personal account: {bkash.accountName}</p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-sm">
        <li>Open bKash and choose <strong>Send Money</strong>.</li>
        <li>Send <strong>৳{bkash.fee}</strong> to the number above.</li>
        <li>Use <strong>your student ID</strong> as the reference.</li>
        <li>Enter your number and the TrxID from the confirmation SMS below.</li>
      </ol>
    </section>
  );
}

function Field({
  label, hint, htmlFor, error, children,
}: { label: string; hint?: string; htmlFor: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-medium">{label}</label>
      {children}
      {hint && !error && <p className="text-xs text-muted-foreground">{hint}</p>}
      {error && <p id={`${htmlFor}-error`} className="text-sm text-destructive">{error}</p>}
    </div>
  );
}
