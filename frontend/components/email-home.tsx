import Link from "next/link";
import { ArrowRight, Clock, FileText, Inbox, Link2, Plus, Send } from "lucide-react";
import { Heading } from "./states";

const folders = [
  { path: "inbox", title: "Inbox", detail: "Read, search, and reply to messages from your connected mailboxes.", icon: Inbox },
  { path: "drafts", title: "Drafts", detail: "Pick up messages you saved for later.", icon: FileText },
  { path: "sent", title: "Sent", detail: "Find messages you’ve already sent.", icon: Send },
  { path: "scheduled", title: "Scheduled", detail: "Review messages queued for a future time.", icon: Clock },
];

export function EmailHome() {
  return <>
    <Heading title="Everyday email" detail="Manage your inbox and write, reply to, or schedule individual emails."
      action={<Link className="button default" href="/workspace/compose"><Plus size={16} aria-hidden="true" /> Compose email</Link>} />
    <div className="grid-two">
      {folders.map(({ path, title, detail, icon: Icon }) =>
        <Link className="card email-destination" href={`/workspace/${path}`} key={path}>
          <span className="icon-box"><Icon size={18} aria-hidden="true" /></span>
          <div><h2>{title}</h2><p>{detail}</p></div>
          <ArrowRight size={17} aria-hidden="true" />
        </Link>)}
    </div>
    <section className="card section-choice">
      <h2>Mailboxes</h2>
      <p>Connect an account, sync messages, or manage the mailboxes you send from.</p>
      <Link className="button outline" href="/workspace/settings/accounts"><Link2 size={15} aria-hidden="true" /> Manage connected accounts</Link>
    </section>
  </>;
}
