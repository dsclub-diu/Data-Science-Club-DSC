import { AvatarUploader } from "@/components/profile/avatar-uploader";
import { ProfileForm } from "@/components/profile/profile-form";
import { requireRoute } from "@/lib/auth";
import { getMyMember } from "@/lib/membership-server";
import type { Interest } from "@/lib/membership";

export const metadata = { title: "Profile" };

export default async function Page() {
  const { user, profile } = await requireRoute("/dashboard/profile");
  const member = await getMyMember(user.id);
  const photo = member?.photo_url ?? profile?.avatar_url ?? null;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-6 px-4 py-10">
      <section className="glass rounded-2xl p-6 md:p-8">
        <h1 className="text-3xl font-bold">Profile</h1>
        <p className="mt-2 text-muted-foreground">Signed in as {user.email}.</p>
        <div className="mt-6"><AvatarUploader userId={user.id} name={profile?.full_name ?? null} url={photo} /></div>
      </section>
      <section className="glass rounded-2xl p-6 md:p-8" aria-label="Details and privacy">
        <ProfileForm
          isMember={!!member}
          initial={{
            full_name: profile?.full_name ?? "",
            phone: member?.phone ?? profile?.phone ?? "",
            github_linkedin: member?.github_linkedin ?? "",
            interests: (member?.interests ?? []) as Interest[],
            email_opt_out: profile?.email_opt_out ?? false,
            show_department: profile?.show_department ?? true,
            show_batch: profile?.show_batch ?? true,
            show_email: profile?.show_email ?? false,
            show_linkedin: profile?.show_linkedin ?? false,
            show_phone: profile?.show_phone ?? false,
          }}
        />
        {member && (
          <p className="mt-6 text-xs text-muted-foreground">
            Student ID, department, batch and graduation month come from your membership and are fixed after approval. Ask
            the committee to change them.
          </p>
        )}
      </section>
    </main>
  );
}
