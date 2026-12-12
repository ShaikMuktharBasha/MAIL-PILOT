"use client";

import { useState } from "react";
import { ArrowRight, CalendarClock, ClipboardList, Inbox, Send } from "lucide-react";
import styles from "./product-tour.module.css";

const views = [
  {
    id: "inbox", title: "Inbox", icon: Inbox, heading: "Pick up every conversation",
    detail: "Open recruiter replies from your connected mailbox and see the context before you respond.",
    columns: ["Conversation", "Status"],
    rows: [
      ["Portfolio review", "Northstar Studio", "New reply"],
      ["Frontend engineer interview", "Fieldwork Labs", "Interview"],
      ["Platform engineering application", "Forma Systems", "Awaiting reply"],
    ],
  },
  {
    id: "campaigns", title: "Campaigns", icon: Send, heading: "Review before you send",
    detail: "Personalize the subject and body for each recipient, then approve the messages you want to schedule.",
    columns: ["Campaign", "Status"],
    rows: [
      ["Design internship outreach", "3 recipients", "Needs review"],
      ["Frontend roles", "4 recipients", "Scheduled"],
      ["Platform engineering roles", "2 recipients", "Completed"],
    ],
  },
  {
    id: "applications", title: "Applications", icon: ClipboardList, heading: "See where each application stands",
    detail: "Keep companies, roles, and application stages together so you can see which opportunities need attention.",
    columns: ["Application", "Stage"],
    rows: [
      ["Frontend engineer", "Fieldwork Labs", "Interview"],
      ["Product design internship", "Northstar Studio", "Replied"],
      ["Platform engineer", "Forma Systems", "Applied"],
    ],
  },
  {
    id: "follow-ups", title: "Follow-ups", icon: CalendarClock, heading: "Plan the next message",
    detail: "Set a date and review your draft from the follow-up manager before putting it in the sending queue.",
    columns: ["Follow-up", "Status"],
    rows: [
      ["Check in on my application", "Forma Systems · Thursday", "Needs review"],
      ["Send interview thank-you", "Fieldwork Labs · Friday", "Scheduled"],
      ["Share a recent project", "Northstar Studio", "Draft"],
    ],
  },
] as const;

export function ProductTour({ className }: { className: string }) {
  const [active, setActive] = useState<(typeof views)[number]>(views[0]);
  const ActiveIcon = active.icon;

  return (
    <section className={`${className} ${styles.tour}`} id="product-tour" aria-labelledby="product-tour-title">
      <h2 id="product-tour-title">Explore the <em>workspace.</em></h2>
      <div className={styles.console}>
        <fieldset className={styles.controls} aria-label="Product tour views">
          {views.map((view) => (
            <label className={styles.control} key={view.id}>
              <input type="radio" name="mailpilot-tour" value={view.id} checked={active.id === view.id} onChange={() => setActive(view)} />
              <span><view.icon size={18} aria-hidden="true" />{view.title}<ArrowRight className={styles.controlArrow} size={16} aria-hidden="true" /></span>
            </label>
          ))}
        </fieldset>
        <div className={styles.example} aria-live="polite">
          <div className={styles.copy}>
            <span className={styles.icon}><ActiveIcon size={24} aria-hidden="true" /></span>
            <h3>{active.heading}</h3>
            <p>{active.detail}</p>
          </div>
          <div className={styles.sample}>
            <table>
              <caption>Example {active.title.toLowerCase()}</caption>
              <thead><tr>{active.columns.map((column) => <th key={column} scope="col">{column}</th>)}</tr></thead>
              <tbody>{active.rows.map(([title, context, status]) => (
                <tr key={title}>
                  <td><strong>{title}</strong><small>{context}</small></td>
                  <td><span className={styles.status}>{status}</span></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
