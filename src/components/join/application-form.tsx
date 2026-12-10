"use client";

import { useActionState, useId, useState } from "react";
import { Send } from "lucide-react";
import { submitApplication, type ApplyState } from "@/app/(public)/join/actions";
import { Button } from "@/components/ui/button";
import {
  DEPARTMENTS,
  INTERESTS,
  MOTIVATION_MAX,
  type ApplicationField,
  type ApplicationValues,
} from "@/lib/membership";
import { cn } from "@/lib/utils";

const input =
  "w-full rounded-lg border border-input bg-background/60 px-3 py-2 text-sm outline-none transition-colors placeholder:text-muted-foreground/70 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 aria-invalid:border-destructive aria-invalid:ring-destructive/30";

export function ApplicationForm({ initial }: { initial: ApplicationValues }) {
  const [state, action, pending] = useActionState<ApplyState, FormData>(submitApplication, { status: "idle" });
  const values = state.status === "error" ? state.values : initial;
  const errors = state.status === "error" ? state.errors : {};
  const [motivationLen, setMotivationLen] = useState(values.motivation.length);
  const uid = useId();
  const id = (f: ApplicationField) => `${uid}-${f}`;
  const err = (f: ApplicationField) =>
    errors[f] ? { "aria-invalid": true, "aria-describedby": `${id(f)}-error` } : {};

  return (
    // React resets uncontrolled forms after an action; re-key so the returned values repopulate it.
    <form key={state.status === "error" ? JSON.stringify(values) : "initial"} action={action} noValidate className="space-y-5">
      {state.status === "error" && state.message && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm">
          {state.message}
        </p>
      )}

      <Field label="Full name" htmlFor={id("full_name")} error={errors.full_name} errorId={`${id("full_name")}-error`}>
        <input id={id("full_name")} name="full_name" autoComplete="name" required maxLength={100} defaultValue={values.full_name} className={input} {...err("full_name")} />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Student ID" htmlFor={id("student_id")} error={errors.student_id} errorId={`${id("student_id")}-error`}>
          <input id={id("student_id")} name="student_id" inputMode="numeric" required maxLength={20} placeholder="221-15-1234" defaultValue={values.student_id} className={input} {...err("student_id")} />
        </Field>
        <Field label="Batch" htmlFor={id("batch")} error={errors.batch} errorId={`${id("batch")}-error`}>
          <input id={id("batch")} name="batch" inputMode="numeric" required maxLength={3} placeholder="61" defaultValue={values.batch} className={input} {...err("batch")} />
        </Field>
      </div>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Department" htmlFor={id("department")} error={errors.department} errorId={`${id("department")}-error`}>
          <input id={id("department")} name="department" list={`${uid}-departments`} required maxLength={60} placeholder="CSE" defaultValue={values.department} className={input} {...err("department")} />
          <datalist id={`${uid}-departments`}>
            {DEPARTMENTS.map((d) => <option key={d} value={d} />)}
          </datalist>
        </Field>
        <Field label="Mobile number" hint="Optional. Only the executive committee can see it." htmlFor={id("phone")} error={errors.phone} errorId={`${id("phone")}-error`}>
          <input id={id("phone")} name="phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={20} placeholder="01712345678" defaultValue={values.phone} className={input} {...err("phone")} />
        </Field>
      </div>

      <fieldset>
        <legend className="text-sm font-medium">What are you interested in? <span className="font-normal text-muted-foreground">(optional)</span></legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {INTERESTS.map((i) => (
            <label key={i.value} className="cursor-pointer">
              <input type="checkbox" name="interests" value={i.value} defaultChecked={values.interests.includes(i.value)} className="peer sr-only" />
              <span className="inline-block rounded-full border border-input px-3 py-1.5 text-sm transition-colors peer-checked:border-brand-blue peer-checked:bg-brand-blue/10 peer-checked:text-brand-blue peer-focus-visible:ring-3 peer-focus-visible:ring-ring/40 hover:border-brand-blue/50">
                {i.label}
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <Field
        label="Why do you want to join?"
        htmlFor={id("motivation")}
        error={errors.motivation}
        errorId={`${id("motivation")}-error`}
        aside={<span className={cn("tabular-nums", motivationLen > MOTIVATION_MAX && "text-destructive")}>{motivationLen}/{MOTIVATION_MAX}</span>}
      >
        <textarea
          id={id("motivation")}
          name="motivation"
          required
          rows={4}
          defaultValue={values.motivation}
          onChange={(e) => setMotivationLen(e.target.value.trim().length)}
          placeholder="A few lines about what you'd like to learn or build."
          className={cn(input, "resize-y")}
          {...err("motivation")}
        />
      </Field>

      <div>
        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="accepted_rules" defaultChecked={values.accepted_rules} className="mt-0.5 size-4 accent-[var(--brand-green)]" {...err("accepted_rules")} />
          <span>I agree to follow the club&apos;s code of conduct: be respectful, credit others&apos; work, and keep shared data private.</span>
        </label>
        {errors.accepted_rules && <p id={`${id("accepted_rules")}-error`} className="mt-1.5 text-sm text-destructive">{errors.accepted_rules}</p>}
      </div>

      <Button type="submit" size="lg" disabled={pending} className="w-full sm:w-auto">
        <Send aria-hidden /> {pending ? "Submitting…" : "Submit application"}
      </Button>
    </form>
  );
}

function Field({
  label, hint, htmlFor, error, errorId, aside, children,
}: {
  label: string; hint?: string; htmlFor: string; error?: string; errorId: string; aside?: React.ReactNode; children: React.ReactNode;
}) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between gap-3 text-sm">
        <label htmlFor={htmlFor} className="font-medium">{label}</label>
        {aside && <span className="text-xs text-muted-foreground">{aside}</span>}
      </div>
      {children}
      {error ? (
        <p id={errorId} className="mt-1.5 text-sm text-destructive">{error}</p>
      ) : (
        hint && <p className="mt-1.5 text-xs text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}
