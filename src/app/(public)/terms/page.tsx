import Link from "next/link";
import { LegalPage, Mail } from "@/components/legal-page";

export const metadata = { title: "Terms", description: "The rules for using the Data Science Club, DIU website and membership." };

export default function Page() {
  return (
    <LegalPage title="Terms" intro="The short version of the rules for using this website and being a member of the Data Science Club (DSC), Daffodil International University.">
      <section>
        <h2>Accounts</h2>
        <ul>
          <li>Sign in with your own Google account and keep it secure. You are responsible for what is done with your account.</li>
          <li>Give true details in the membership form. Applications with wrong details or a payment we can&rsquo;t find may be rejected.</li>
        </ul>
      </section>
      <section>
        <h2>Membership and fees</h2>
        <ul>
          <li>Membership starts once the committee verifies your bKash payment and approves your application.</li>
          <li>The fee shown on the join page is the current fee. Fees are not refundable once your membership is approved; if your application is rejected, contact us about your payment.</li>
          <li>Your membership becomes alumni after your expected graduation. The committee may suspend a membership for breaking club or university rules.</li>
        </ul>
      </section>
      <section>
        <h2>ID cards</h2>
        <p>Your digital ID card is personal. Don&rsquo;t share or alter it. Event staff may check it by its QR code, and it stops verifying if your membership is suspended or ends.</p>
      </section>
      <section>
        <h2>What you post</h2>
        <ul>
          <li>Announcements, resources and study groups must be relevant to the club, respectful and legal. Don&rsquo;t share others&rsquo; personal data or content you don&rsquo;t have the right to share.</li>
          <li>The committee may hide or remove posts and groups that break these rules.</li>
        </ul>
      </section>
      <section>
        <h2>The website</h2>
        <p>We run this site on a best-effort basis for club members and may change or pause features. Don&rsquo;t try to access data or tools that aren&rsquo;t meant for you; report security problems to us instead.</p>
      </section>
      <section>
        <h2>Privacy and contact</h2>
        <p>How we handle your data is explained in the <Link href="/privacy">privacy notice</Link>. Questions about these terms: <Mail subject="Terms" />.</p>
      </section>
    </LegalPage>
  );
}
