import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, CalendarClock, ChartNoAxesCombined, ChevronDown, ClipboardList, FileText, Inbox, Paperclip, Send, Users } from "lucide-react";
import { Brand } from "@/components/brand";
import { ProductTour } from "./product-tour";
import flightArtwork from "./mailpilot-flight.webp";
import styles from "./landing.module.css";

export const metadata: Metadata = {
  title: { absolute: "MailPilot — Email and recruiter outreach" },
  description: "Manage everyday email, review recruiter campaigns, and track applications and follow-ups in separate MailPilot workspaces.",
  verification: { google: "PLfuHsE-NMLGBV0rUXO1YA4jaLTR1yT6LmrT8iZKLFQ" },
};

const sampleOutreach = [
  { initials: "NS", company: "Northstar Studio", role: "Product design internship", status: "Ready to review", tone: "review" },
  { initials: "FL", company: "Fieldwork Labs", role: "Frontend engineer", status: "Replied", tone: "reply" },
  { initials: "FS", company: "Forma Systems", role: "Platform engineer", status: "Follow-up due", tone: "followUp" },
] as const;

const features = [
  { icon: Users, title: "Organize recruiter contacts", detail: "Import a spreadsheet, check for duplicate addresses, and keep contacts organized by company and role." },
  { icon: FileText, title: "Reuse templates and résumés", detail: "Start drafts from saved templates and choose a versioned résumé from your private library." },
  { icon: CalendarClock, title: "Track applications and follow-ups", detail: "Record interviews and replies, plan your next message, and approve follow-ups when they’re ready." },
  { icon: ChartNoAxesCombined, title: "Review campaign results", detail: "See what was sent, which messages received replies, and which deliveries need attention." },
];

const workflow = [
  { icon: Users, title: "Prepare your outreach", detail: "Import contacts, choose a template, and attach the right résumé." },
  { icon: ClipboardList, title: "Review each message", detail: "Check the subject and body for each recipient before approving a campaign." },
  { icon: CalendarClock, title: "Follow up on replies", detail: "Track the conversation alongside the application and set a reminder when you need one." },
];

const questions = [
  { question: "Can I review a campaign before it sends?", answer: "Yes. You can review and edit each recipient’s subject and message before approving the campaign." },
  { question: "Can I use different résumés for different roles?", answer: "Upload each version to your private résumé library, then select the relevant file when you prepare an outreach campaign." },
  { question: "Where do I see replies and upcoming follow-ups?", answer: "Open the inbox to read replies from your connected mailbox. Use the application tracker and follow-up manager to track replies, interviews, and reminders." },
];

function WorkspacePreview() {
  return (
    <figure className={styles.preview} aria-labelledby="workspace-preview">
      <figcaption id="workspace-preview" className={styles.previewCaption}>Example outreach workspace</figcaption>
      <div className={styles.previewWindow}>
        <div className={styles.windowBar} aria-hidden="true">
          <span className={styles.windowDots}><i /><i /><i /></span>
          <span>MailPilot workspace</span>
        </div>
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
      <header className={`${styles.header} ${styles.landingHeader}`}>
        <div className={`${styles.shell} ${styles.nav}`}>
          <Link className={styles.brand} href="/" aria-label="MailPilot home"><Brand /></Link>
          <nav className={styles.navigation} aria-label="Main navigation">
            <a href="#product-tour">Product tour</a>
            <a href="#workspaces">Workspaces</a>
            <a href="#workflow">How it works</a>
          </nav>
          <div className={styles.navActions}>
            <Link className={styles.signIn} href="/login">Sign in</Link>
            <Link className={styles.button} href="/register">Get started <ArrowUpRight size={16} aria-hidden="true" /></Link>
          </div>
        </div>
      </header>

      <main>
        <section className={styles.heroBand} aria-labelledby="landing-title">
          <div className={styles.heroArtwork}>
            <Image src={flightArtwork} alt="" fill preload sizes="(max-width: 960px) 100vw, 77vw" />
          </div>
          <div className={`${styles.shell} ${styles.hero}`}>
            <div className={styles.heroCopy}>
              <h1 id="landing-title">Everyday email. <em>Recruiter outreach.</em></h1>
              <p>Read, reply, and schedule everyday messages. Switch to Recruiter Outreach when you’re working on applications or campaigns.</p>
              <div className={styles.heroActions}>
                <Link className={styles.button} href="/register">Create your workspace <ArrowRight size={19} aria-hidden="true" /></Link>
                <a className={styles.textLink} href="#product-tour">Take the product tour <ArrowDown size={17} aria-hidden="true" /></a>
              </div>
            </div>
            <WorkspacePreview />
          </div>
        </section>

        <section className={`${styles.shell} ${styles.workspaces}`} id="workspaces" aria-labelledby="workspaces-title">
          <h2 id="workspaces-title">Choose your workspace</h2>
          <div className={styles.workspaceCards}>
            <article className={styles.workspaceCard} aria-labelledby="email-section-title">
              <span className={styles.featureIcon}><Inbox size={23} aria-hidden="true" /></span>
              <h3 id="email-section-title">Everyday Email</h3>
              <p>Opens first after sign-in. Read and reply to messages from your connected mailboxes.</p>
              <ul>
                <li><FileText size={16} aria-hidden="true" /> Save and edit drafts</li>
                <li><CalendarClock size={16} aria-hidden="true" /> Schedule individual emails</li>
              </ul>
              <a className={styles.textLink} href="#product-tour">Explore the product tour <ArrowRight size={17} aria-hidden="true" /></a>
            </article>
            <article className={`${styles.workspaceCard} ${styles.outreachWorkspace}`} aria-labelledby="outreach-section-title">
              <span className={styles.featureIcon}><Send size={23} aria-hidden="true" /></span>
              <h3 id="outreach-section-title">Recruiter Outreach</h3>
              <p>Open it from the sidebar when you’re job hunting. Keep recruiter contacts, templates, and résumés together.</p>
              <ul>
                <li><ClipboardList size={16} aria-hidden="true" /> Review each campaign message</li>
                <li><CalendarClock size={16} aria-hidden="true" /> Track applications and follow-ups</li>
              </ul>
              <a className={styles.textLink} href="#features">See outreach tools <ArrowRight size={17} aria-hidden="true" /></a>
            </article>
          </div>
        </section>

        <ProductTour className={styles.shell} />

        <section className={`${styles.shell} ${styles.features}`} id="features" aria-labelledby="features-title">
          <h2 id="features-title">Tools for every stage <em>of outreach.</em></h2>
          <div className={styles.spotlights}>
            <article className={`${styles.spotlight} ${styles.draftSpotlight}`}>
              <div className={styles.spotlightCopy}>
                <span className={styles.featureIcon}><Send size={22} aria-hidden="true" /></span>
                <h3>Personalize every introduction</h3>
                <p>Review each recipient’s subject, message, and résumé before approving outreach.</p>
              </div>
              <figure className={styles.mockup}>
                <figcaption><FileText size={16} aria-hidden="true" /> Example draft</figcaption>
                <div className={styles.draftBody}>
                  <p><span>To</span> Nora at Northstar Studio</p>
                  <p><span>Subject</span> Product design internship</p>
                  <blockquote>Hi Nora, I enjoyed seeing your team’s recent work and would love to share my portfolio.</blockquote>
                  <span className={styles.attachment}><Paperclip size={14} aria-hidden="true" /> Design résumé.pdf</span>
                </div>
              </figure>
            </article>
            <article className={`${styles.spotlight} ${styles.inboxSpotlight}`}>
              <div className={styles.spotlightCopy}>
                <span className={styles.featureIcon}><Inbox size={22} aria-hidden="true" /></span>
                <h3>Keep replies in context</h3>
                <p>Read recruiter replies from your connected mailbox and track the next step for each application.</p>
              </div>
              <figure className={styles.mockup}>
                <figcaption><Inbox size={16} aria-hidden="true" /> Example recruiter reply</figcaption>
                <div className={styles.replyBody}>
                  <div className={styles.sender}>
                    <span className={`${styles.avatar} ${styles.reply}`} aria-hidden="true">FL</span>
                    <div><strong>Fieldwork Labs</strong><small>Frontend engineer</small></div>
                  </div>
                  <blockquote>Thanks for reaching out. Are you available for a first interview this week?</blockquote>
                  <span className={`${styles.status} ${styles.reply}`}>Interview</span>
                </div>
              </figure>
            </article>
          </div>
          <ul className={styles.featureList}>
            {features.map(({ icon: Icon, title, detail }) => (
              <li className={styles.feature} key={title}>
                <span className={styles.featureIcon}><Icon size={23} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{detail}</p>
              </li>
            ))}
          </ul>
          <p className={styles.featureIntro}>MailPilot uses your permission to connect to Gmail, sync mail and replies, and send messages you approve. <Link href="/privacy">How MailPilot uses mailbox data <ArrowUpRight size={14} aria-hidden="true" /></Link></p>
        </section>

        <section className={styles.workflowBand} id="workflow" aria-labelledby="workflow-title">
          <div className={`${styles.shell} ${styles.workflow}`}>
            <div className={styles.workflowIntro}>
              <h2 id="workflow-title">From first email to <em>follow-up.</em></h2>
              <Link className={`${styles.button} ${styles.lightButton}`} href="/register">Get started <ArrowRight size={19} aria-hidden="true" /></Link>
            </div>
            <ol className={styles.steps}>
              {workflow.map(({ icon: Icon, title, detail }) => (
                <li className={styles.step} key={title}>
                  <span className={styles.stepIcon}><Icon size={21} aria-hidden="true" /></span>
                  <h3>{title}</h3><p>{detail}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className={`${styles.shell} ${styles.faq}`} aria-labelledby="faq-title">
          <h2 id="faq-title">Common questions</h2>
          <div className={styles.questions}>
            {questions.map(({ question, answer }) => (
              <details key={question}>
                <summary>{question}<ChevronDown size={19} aria-hidden="true" /></summary>
                <p>{answer}</p>
              </details>
            ))}
          </div>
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
