"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/auth";
import { sendMail } from "@/lib/mailer";
import {
  normalizeBdPhone,
  readApplication,
  validateApplication,
  type ApplicationValues,
  type FieldErrors,
} from "@/lib/membership";
import { createClient } from "@/lib/supabase/server";

export type ApplyState =
  | { status: "idle" }
  | { status: "error"; message?: string; errors: FieldErrors; values: ApplicationValues };

export async function submitApplication(_prev: ApplyState, form: FormData): Promise<ApplyState> {
  const { user, profile } = await getSession();
  const values = readApplication(form);
  if (!user) return { status: "error", message: "Your session has expired. Please sign in again.", errors: {}, values };
  if (profile?.member_since) return { status: "error", message: "You're already a member.", errors: {}, values };

  const errors = validateApplication(values);
  if (Object.keys(errors).length) {
    return { status: "error", message: "Please fix the highlighted fields.", errors, values };
  }

  const supabase = await createClient();
  // Profile fields first (own row; RLS + column grants), then the application.
  const { error: profileError } = await supabase
    .from("profiles")
    .update({
      full_name: values.full_name,
      student_id: values.student_id,
      department: values.department,
      batch: values.batch,
      phone: values.phone ? normalizeBdPhone(values.phone) : null,
    })
    .eq("id", user.id);
  if (profileError) {
    if (profileError.code === "23505") {
      return {
        status: "error",
        message: "Please fix the highlighted fields.",
        errors: { student_id: "This student ID is already registered to another account. Contact the club if that's a mistake." },
        values,
      };
    }
    console.error("[join] profile update failed:", profileError.message);
    return { status: "error", message: "We couldn't save your application. Please try again.", errors: {}, values };
  }

  const { error } = await supabase.from("membership_applications").insert({
    motivation: values.motivation,
    interests: values.interests,
    accepted_rules: values.accepted_rules,
  });
  if (error) {
    // 23505: an application is already open (e.g. submitted twice in two tabs).
    if (error.code !== "23505") {
      console.error("[join] insert failed:", error.message);
      return { status: "error", message: "We couldn't save your application. Please try again.", errors: {}, values };
    }
  } else if (user.email) {
    // Best effort: the application is saved even if mail fails.
    const first = values.full_name.split(" ")[0];
    sendMail({
      to: user.email,
      subject: "We received your DSC membership application",
      html: `<p>Hi ${escapeHtml(first)},</p><p>Thanks for applying to the Data Science Club, DIU. The executive committee will review your application, and you can check its status any time on the Join page.</p><p>In data we trust,<br>DSC DIU</p>`,
    }).catch((e) => console.error("[join] confirmation email failed:", e instanceof Error ? e.message : e));
  }

  revalidatePath("/join");
  return { status: "idle" };
}

export async function withdrawApplication(): Promise<void> {
  const { user } = await getSession();
  if (!user) return;
  const supabase = await createClient();
  const { error } = await supabase
    .from("membership_applications")
    .update({ status: "withdrawn" })
    .eq("member_id", user.id)
    .eq("status", "pending");
  if (error) console.error("[join] withdraw failed:", error.message);
  revalidatePath("/join");
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}
