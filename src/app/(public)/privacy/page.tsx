import { LegalPage, Mail } from "@/components/legal-page";

export const metadata = { title: "Privacy", description: "What the Data Science Club, DIU stores about you, why, who sees it, and how to have it deleted." };

export default function Page() {
  return (
    <LegalPage title="Privacy" intro="What the Data Science Club (DSC), Daffodil International University stores about you, why, who can see it, and how to have it removed.">
      <section>
        <h2>What we store</h2>
        <ul>
          <li><strong>From Google sign-in:</strong> your name, email address and profile photo. We never see your Google password.</li>
          <li><strong>From the membership form:</strong> student ID, department, batch, expected graduation, university email, phone number, interests and, if you add them, a photo and a LinkedIn/GitHub link.</li>
          <li><strong>Payment proof:</strong> the bKash number you paid from, the bKash transaction ID (TrxID) and the fee amount. We never ask for your bKash PIN.</li>
          <li><strong>Membership records:</strong> your member code, status (pending, active, alumni, suspended), who approved you and when, and your ID card.</li>
          <li><strong>Club activity:</strong> committee positions, announcements and resources you post, study groups you join, and emails we send you.</li>
          <li><strong>Committee history:</strong> for past committees, admins may record a member by name, photo, department and batch even without an account.</li>
          <li><strong>A security log</strong> of important actions (approvals, role changes, edits by admins).</li>
        </ul>
      </section>
      <section>
        <h2>Why</h2>
        <ul>
          <li>To run the club: sign you in, check your payment, approve your membership and issue your ID card.</li>
          <li>To let event staff verify your ID card by its QR code.</li>
          <li>To email you about your application, club news and events. You can turn off bulk club emails in your profile; emails about your own membership still arrive.</li>
          <li>To show the committee on the public site, and to keep the club accountable through the security log.</li>
        </ul>
        <p className="mt-2">We don&rsquo;t sell your data, show ads or use it for anything unrelated to the club.</p>
      </section>
      <section>
        <h2>Who sees it</h2>
        <ul>
          <li><strong>Everyone:</strong> only committee members&rsquo; name, photo and position, plus whatever you switch on in your profile (department and batch by default; email, phone and links only if you choose).</li>
          <li><strong>Other members:</strong> study group rosters follow the same profile switches.</li>
          <li><strong>Committee members</strong> see only what their role needs; for example, approvers see applications and payment details, and the treasurer sees the member list.</li>
          <li><strong>Event staff</strong> scanning your card see your name, photo, member code, department, batch, committee position and whether your membership is valid.</li>
          <li><strong>Our service providers</strong> store or deliver it for us: Supabase (database and files), Vercel (website hosting) and Google (sign-in and email).</li>
        </ul>
      </section>
      <section>
        <h2>How long</h2>
        <p>We keep your data while you are a member or alumnus. A rejected application stays on your account so you can see why and apply again, until you ask us to delete it. The security log can&rsquo;t be edited, so its entries stay even after other data is deleted.</p>
      </section>
      <section>
        <h2>Your choices and deletion</h2>
        <p>
          You can update your profile and visibility switches at any time from your dashboard. To get a copy of your data, correct
          something you can&rsquo;t change yourself, or have your account and membership deleted, email <Mail subject="Data request" /> from
          the address you sign in with. Deleting your membership also invalidates your ID card.
        </p>
      </section>
      <section>
        <h2>Cookies</h2>
        <p>We use only the cookies needed to keep you signed in and to sign you out after inactivity, and your browser remembers your light/dark choice. No tracking or advertising cookies.</p>
      </section>
    </LegalPage>
  );
}
