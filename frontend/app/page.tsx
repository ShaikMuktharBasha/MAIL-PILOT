import Link from "next/link";
import { ArrowDownRight, ArrowRight, CalendarClock, Check, Inbox, Send, Users } from "lucide-react";
import { Brand } from "@/components/brand";

export default function Landing() {
  return <div className="landing">
    <header className="landing-nav"><Link href="/"><Brand /></Link><div><Link className="button ghost" href="/login">Sign in</Link><Link className="button default" href="/register">Get started <ArrowRight size={16} /></Link></div></header>
    <main className="landing-inner">
      <section className="landing-hero">
        <p className="kicker"><span /> EMAIL &amp; OUTREACH WORKSPACE</p>
        <h1>Make every email<br /><em>count.</em></h1>
        <p>Manage your inbox, personalize recruiter outreach, and keep every job application moving from one workspace.</p>
        <Link className="button default" href="/register">Create your workspace <ArrowRight size={17} /></Link>
      </section>
      <section className="landing-preview" aria-label="MailPilot capabilities">
        <div className="preview-top"><span><i /><i /><i /></span><span>MailPilot workspace</span><ArrowDownRight size={17} /></div>
        <div className="preview-body">
          <div className="preview-title"><Send size={21} /><div><small>HR OUTREACH</small><h2>From first email to follow-up.</h2></div></div>
          {[{ icon: Inbox, title: "Connect your inbox", detail: "Gmail and Microsoft Outlook" },
            { icon: Users, title: "Personalize recruiter outreach", detail: "Review each recipient’s message" },
            { icon: CalendarClock, title: "Keep track of applications", detail: "Replies, interviews, and follow-ups" }].map(({ icon: Icon, title, detail }) =>
              <div className="preview-row" key={title}><span className="icon-box"><Icon size={18} /></span><div><strong>{title}</strong><small>{detail}</small></div><Check size={17} /></div>)}
        </div>
      </section>
    </main>
    <footer className="landing-foot"><Brand /><span>Your intelligent email command center.</span></footer>
  </div>;
}
