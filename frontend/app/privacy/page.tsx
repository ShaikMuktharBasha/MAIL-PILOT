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
          <p>When you approve Connect Gmail, MailPilot uses the Gmail API to access your mailbox address, sender and recipient addresses, message subjects and bodies, timestamps, labels, and identifiers for messages and conversations. It uses this data to show your inbox and other folders, link recruiter replies to your outreach, and keep track of follow-ups. It also uses the permission to make mailbox changes you request and to send messages you approve. When you open a mailbox attachment, MailPilot retrieves it from the provider on request.</p>
          <p>MailPilot stores synchronized messages and their metadata in its hosted database so they can be displayed and searched in your workspace. MailPilot limits workspace access by account and encrypts OAuth credentials before storing them. The public site uses HTTPS.</p>
        </section>

        <section>
          <h2>Service providers and AI requests</h2>
          <p>Render hosts the application, and Neon hosts its PostgreSQL database. Google receives mailbox requests and supports sign-in. When you approve sending a message, its contents and attachments are sent through the selected mail provider to the recipients you specify.</p>
          <p>When you request AI assistance, MailPilot can send your prompt, recent messages from the current AI chat, relevant profile details, and the message, conversation, or workspace context you select to the configured provider. Campaign personalization can also send the draft and relevant contact details. MailPilot connects directly to the provider you select. GroqCloud runs OpenAI’s GPT-OSS 120B model by default on Groq infrastructure. OpenAI and Google Gemini are also supported. Each cloud integration requires the operator to confirm no-training settings before use. The Gemini integration requires paid-service terms. MailPilot saves AI Assistant prompts and replies in your account so you can reopen conversations, along with generated text from other workspace features.</p>
        </section>

        <section>
          <h2>Google Workspace data and Limited Use</h2>
          <p>MailPilot’s use and transfer of raw and derived Google Workspace API data adheres to the <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements. MailPilot uses Gmail data to provide the mailbox features you request. MailPilot does not sell this data or use or transfer it to train or improve generalized AI or machine learning models.</p>
        </section>

        <section>
          <h2>Retention, disconnecting, and deletion requests</h2>
          <p>Use Connected Accounts in MailPilot to disconnect a mailbox. Disconnecting stops further synchronization and clears the credential stored by MailPilot. Previously synchronized messages and workspace records can remain in MailPilot after a disconnect. You can also remove MailPilot’s access from the connections settings in your Google Account.</p>
          <p>For privacy questions or to request deletion of data held by MailPilot, use the support contact shown on the MailPilot consent screen.</p>
        </section>
      </main>
    </div>
  );
}
