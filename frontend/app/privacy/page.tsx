import type { Metadata } from "next";
import Link from "next/link";
import { Brand } from "@/components/brand";
import styles from "../landing.module.css";

export const metadata: Metadata = { title: "Privacy policy" };

export default function PrivacyPage() {
  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.footerInner}`}>
          <Link className={styles.brand} href="/" aria-label="MailPilot home"><Brand /></Link>
        </div>
      </header>
      <main className={`${styles.shell} ${styles.policy}`}>
        <h1>MailPilot privacy policy</h1>
        <p>MailPilot helps you manage email, recruiter outreach, and job applications. This policy describes the data the service uses to provide those features.</p>

        <section>
          <h2>Account and workspace data</h2>
          <p>MailPilot stores your account email, profile, and workspace records, including contacts, drafts, applications, follow-ups, and files you upload. If you use Sign in with Google, MailPilot uses your Google account identifier, email, and display name to create or find your MailPilot account. MailPilot uses browser cookies to keep you signed in and complete account connections.</p>
        </section>

        <section>
          <h2>Connected Gmail accounts</h2>
          <p>When you approve Connect Gmail, MailPilot requests access to read, compose, and send email. It uses that permission to synchronize messages and replies, display mailbox conversations, make mailbox changes you request, and deliver messages you approve. MailPilot stores copies of synchronized messages and their metadata in its hosted database. OAuth credentials are encrypted before they are stored.</p>
        </section>

        <section>
          <h2>Service providers and AI requests</h2>
          <p>Render hosts the application and its database. Google processes the mailbox requests and supports sign-in. If AI features are configured and you request assistance with a message or include workspace context, relevant message excerpts and workspace details can be sent to the selected AI provider, OpenAI or Google Gemini, to generate the requested response.</p>
        </section>

        <section>
          <h2>Disconnecting a mailbox</h2>
          <p>Use Connected Accounts in MailPilot to disconnect a mailbox. Disconnecting stops further synchronization and clears the credential stored by MailPilot. Previously synchronized messages and workspace records can remain in MailPilot after a disconnect. You can also remove MailPilot’s access from the connections settings in your Google Account.</p>
          <p>For privacy questions or to request deletion of data held by MailPilot, use the support contact shown on the MailPilot consent screen.</p>
        </section>
      </main>
    </div>
  );
}
