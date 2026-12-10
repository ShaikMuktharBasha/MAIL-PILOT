"use client";

import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { ArrowUpRight, CalendarClock, CircleAlert, Inbox, Link2, Mail, Plus, Send, Target, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api, formatDate } from "@/lib/api";
import { Empty, Heading, QueryStatus } from "./states";

type Item = { id: string; label: string; at: string };
type DashboardData = {
  totals: Record<string, number>;
  activity: { day: string; sent: number; received: number }[];
  campaigns: Item[];
  replies: Item[];
  followups: Item[];
  scheduled: Item[];
};

const metrics = [
  { key: "sent", label: "Emails sent", icon: Send }, { key: "received", label: "Emails received", icon: Inbox },
  { key: "campaigns", label: "Active campaigns", icon: Target }, { key: "applications", label: "Applications sent", icon: Users },
  { key: "replies", label: "Recruiter replies", icon: Mail }, { key: "followups", label: "Follow-ups due", icon: CalendarClock },
  { key: "failed", label: "Failed emails", icon: CircleAlert }, { key: "accounts", label: "Connected accounts", icon: Link2 },
];

export function Dashboard({ title }: { title: string }) {
  const result = useQuery({ queryKey: ["dashboard"], queryFn: () => api<DashboardData>("/analytics/dashboard") });
  return <>
    <Heading title={title} detail="Monitor your email, outreach, and application activity." action={<div className="actions">
      <Link className="button outline" href="/workspace/compose">Compose</Link>
      <Link className="button default" href="/workspace/campaigns/create"><Plus size={16} /> New campaign</Link>
    </div>} />
    <QueryStatus pending={result.isPending} error={result.error} retry={() => void result.refetch()} />
    {result.data && <>
      <div className="metric-grid">{metrics.map(({ key, label, icon: Icon }) => <div className="metric" key={key}>
        <div className="metric-label">{label}<Icon size={16} /></div><strong>{result.data.totals[key]}</strong>
      </div>)}</div>
      <div className="grid-two">
        <section className="card"><div><h2>Email activity</h2><small>Last 14 days</small></div>
          <div style={{ width: "100%", height: 240, minWidth: 0 }}>
            {result.data.activity.some((row) => row.sent || row.received) ? <ResponsiveContainer>
              <AreaChart data={result.data.activity}><CartesianGrid stroke="var(--line)" vertical={false} />
                <XAxis dataKey="day" tick={{ fill: "var(--muted)", fontSize: 11 }} minTickGap={22} />
                <YAxis allowDecimals={false} width={30} tick={{ fill: "var(--muted)", fontSize: 11 }} />
                <Tooltip contentStyle={{ background: "var(--card)", borderColor: "var(--line)" }} />
                <Area dataKey="received" name="Received" stroke="var(--success)" fill="var(--success)" fillOpacity={0.12} />
                <Area dataKey="sent" name="Sent" stroke="var(--primary)" fill="var(--primary)" fillOpacity={0.15} />
              </AreaChart></ResponsiveContainer> : <Empty>Activity appears after you send email or sync a connected inbox.</Empty>}
          </div>
        </section>
        <section className="card"><h2>Quick actions</h2>{[
          ["contacts/import", "Import recruiter contacts"], ["resumes", "Upload a resume"],
          ["assistant", "Ask the AI assistant"], ["settings/accounts", "Connect a mailbox"],
        ].map(([href, label]) => <Link className="button outline" key={href} href={"/workspace/" + href}>{label}<ArrowUpRight size={15} /></Link>)}</section>
      </div>
      <div className="grid-two">
        <Recent title="Recent campaigns" items={result.data.campaigns} path="campaigns" empty="Create a campaign to organize your recruiter outreach." />
        <Recent title="Recruiter replies" items={result.data.replies} path="messages" empty="Matched replies appear after mailbox sync." />
        <Recent title="Upcoming follow-ups" items={result.data.followups} empty="You have no upcoming follow-ups." />
        <Recent title="Scheduled emails" items={result.data.scheduled} path="messages" empty="You have no scheduled emails." />
      </div>
    </>}
  </>;
}

function Recent({ title, items, path, empty }: { title: string; items: Item[]; path?: string; empty: string }) {
  return <section className="card"><h2>{title}</h2>{items.length ? <div className="table-wrap"><table><tbody>
    {items.map((item) => <tr key={item.id}><td>{path ? <Link href={"/workspace/" + path + "/" + item.id}>{item.label}</Link> : <Link href="/workspace/followups">{item.label}</Link>}</td><td><small>{formatDate(item.at)}</small></td></tr>)}
  </tbody></table></div> : <Empty>{empty}</Empty>}</section>;
}
