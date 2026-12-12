import type { Metadata } from "next";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, CalendarClock, ChartNoAxesCombined, Check, ClipboardList, FileText, Inbox, Send, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { ProductTour } from "./product-tour";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: { absolute: "MailPilot — Email and recruiter outreach" },
  description: "Review recruiter outreach, manage email replies, and track applications and follow-ups in MailPilot.",
  verification: { google: "PLfuHsE-NMLGBV0rUXO1YA4jaLTR1yT6LmrT8iZKLFQ" },
};

const sampleOutreach = [
  { initials: "NS", company: "Northstar Studio", role: "Product design internship", status: "Ready to review", tone: "review" },
  { initials: "FL", company: "Fieldwork Labs", role: "Frontend engineer", status: "Replied", tone: "reply" },
  { initials: "FS", company: "Forma Systems", role: "Platform engineer", status: "Follow-up due", tone: "followUp" },
] as const;

const features = [
  { icon: Inbox, title: "Manage your inbox", detail: "Read replies, compose messages, and keep recruiter conversations together." },
  { icon: Send, title: "Review recruiter outreach", detail: "Personalize drafts for each recipient and review every message before scheduling." },
  { icon: Users, title: "Organize recruiter contacts", detail: "Import a spreadsheet, check for duplicate addresses, and keep contacts organized by company and role." },
  { icon: FileText, title: "Reuse templates and résumés", detail: "Start drafts from saved templates and choose a versioned résumé from your private library." },
  { icon: CalendarClock, title: "Track applications and follow-ups", detail: "Record interviews and replies, plan your next message, and approve follow-ups when they’re ready." },
  { icon: ChartNoAxesCombined, title: "Review campaign results", detail: "See what was sent, which messages received replies, and which deliveries need attention." },
];

const workflow = [
  { title: "Prepare your outreach", detail: "Import contacts, choose a template, and attach the right résumé." },
  { title: "Review each message", detail: "Check the subject and body for each recipient before approving a campaign." },
  { title: "Follow up on replies", detail: "Track the conversation alongside the application and set a reminder when you need one." },
];

function WorkspacePreview() {
  return (
    <figure className={styles.preview} aria-labelledby="workspace-preview">
      <figcaption id="workspace-preview" className={styles.previewCaption}>Example workspace</figcaption>
      <div className={styles.previewWindow}>
        <div className={styles.previewRail} aria-hidden="true">
          <span className={styles.previewLogo}><Send size={16} /></span>
          <Inbox size={17} />
          <span className={styles.previewSelected}><Send size={17} /></span>
          <ClipboardList size={17} />
          <CalendarClock size={17} />
        </div>
        <div className={styles.previewContent}>
          <div className={styles.previewHeading}>
            <div><p>Campaigns</p><h2>Outreach review</h2></div>
            <span className={styles.previewHeadingIcon}><ClipboardList size={19} aria-hidden="true" /></span>
          </div>
          <ul className={styles.previewList}>
            {sampleOutreach.map(({ initials, company, role, status, tone }) => (
              <li className={styles.previewRow} key={company}>
                <span className={`${styles.avatar} ${styles[tone]}`} aria-hidden="true">{initials}</span>
                <div className={styles.previewCompany}><strong>{company}</strong><span>{role}</span></div>
                <span className={`${styles.status} ${styles[tone]}`}>{status}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className={styles.followUpCard}>
        <span className={styles.followUpIcon}><CalendarClock size={21} aria-hidden="true" /></span>
        <div><strong>Next follow-up</strong><p>Forma Systems · Thursday, 10 AM</p></div>
      </div>
    </figure>
  );
}

export default function Landing() {
  return (
    <div className={styles.page} id="top">
      <header className={styles.header}>
        <div className={`${styles.shell} ${styles.nav}`}>
          <Link className={styles.brand} href="/" aria-label="MailPilot home"><Brand /></Link>
          <nav className={styles.navigation} aria-label="Main navigation">
            <a href="#features">Features</a>
            <a href="#workflow">How it works</a>
          </nav>
          <div className={styles.navActions}>
            <Link className={styles.signIn} href="/login">Sign in</Link>
            <Link className={styles.button} href="/register">Get started <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
      </header>

      <main>
        <section className={`${styles.shell} ${styles.hero}`} aria-labelledby="landing-title">
          <div className={styles.heroCopy}>
            <h1 id="landing-title">Run your job search <em>from one inbox.</em></h1>
            <p>Review recruiter emails, manage replies, and plan your next follow-up from one workspace.</p>
            <div className={styles.heroActions}>
              <Link className={styles.button} href="/register">Create your workspace <ArrowRight size={19} aria-hidden="true" /></Link>
              <a className={styles.textLink} href="#product-tour">Take the product tour <ArrowDown size={17} aria-hidden="true" /></a>
            </div>
          </div>
          <WorkspacePreview />
        </section>

        <ProductTour className={styles.shell} />

        <section className={`${styles.shell} ${styles.features}`} id="features" aria-labelledby="features-title">
          <h2 id="features-title">Tools for every stage of outreach</h2>
          <p className={styles.featureIntro}>MailPilot uses your permission to connect to Gmail, sync mail and replies, and send messages you approve. <Link href="/privacy">Read how MailPilot uses mailbox data.</Link></p>
          <ul className={styles.featureList}>
            {features.map(({ icon: Icon, title, detail }) => (
              <li className={styles.feature} key={title}>
                <span className={styles.featureIcon}><Icon size={23} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{detail}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className={`${styles.shell} ${styles.workflow}`} id="workflow" aria-labelledby="workflow-title">
          <div className={styles.workflowIntro}>
            <h2 id="workflow-title">From first email to <em>follow-up.</em></h2>
            <Link className={`${styles.button} ${styles.lightButton}`} href="/register">Get started <ArrowRight size={19} aria-hidden="true" /></Link>
          </div>
          <ol className={styles.steps}>
            {workflow.map(({ title, detail }) => (
              <li className={styles.step} key={title}>
                <span className={styles.stepIcon}><Check size={17} aria-hidden="true" /></span>
                <div><h3>{title}</h3><p>{detail}</p></div>
              </li>
            ))}
          </ol>
        </section>
      </main>

      <footer className={styles.footer}>
        <div className={`${styles.shell} ${styles.footerInner}`}>
          <Link className={styles.brand} href="/" aria-label="MailPilot home"><Brand /></Link>
          <div className={styles.footerLinks}>
            <Link className={styles.textLink} href="/privacy">Privacy policy</Link>
            <a className={styles.textLink} href="#top">Back to top <ArrowUpRight size={16} aria-hidden="true" /></a>
          </div>
        </div>
      </footer>
    </div>
  );
}
