"use client";

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useData } from "@/lib/data";
import { Dashboard } from "./dashboard";
import { Empty, Heading, QueryStatus } from "./states";

type Report = { attempted: number; provider_accepted: number; confirmed_deliveries: number; replies: number; bounces: number;
  simulated: number; failed: number; reply_rate: number; application_status: Record<string, number>;
  campaign_performance: { name: string; accepted: number; replies: number; failed: number; simulated: number }[];
  weekly_outreach: { name: string; total: number }[]; monthly_applications: { name: string; total: number }[];
  average_response_hours: number | null };
const metrics = [["attempted", "Attempts"], ["provider_accepted", "Provider accepted"], ["confirmed_deliveries", "Confirmed deliveries"],
  ["replies", "Replies"], ["bounces", "Bounces"], ["failed", "Failed"], ["reply_rate", "Reply rate"], ["simulated", "Simulated"]] as const;

export function Reports({ kind }: { kind: string }) {
  const report = useData<Report>("/analytics/report");
  if (kind === "email") return <><Dashboard title="Email Analytics" /><div><a className="button outline" href="/api/analytics/report.csv">Download CSV report</a></div></>;
  return <><Heading title={kind === "campaigns" ? "Campaign Analytics" : "Productivity Reports"}
    detail={kind === "campaigns" ? "Track provider outcomes and recruiter responses." : "Review recorded application stages and outreach activity."}
    action={<a className="button outline" href="/api/analytics/report.csv">Download CSV</a>} />
    <QueryStatus pending={report.isPending} error={report.error} />
    {report.data && <><div className="metric-grid">{metrics.map(([key, label]) => <div className="metric" key={key}><small>{label}</small><strong>
      {report.data![key]}{key === "reply_rate" ? "%" : ""}</strong></div>)}</div>
      {report.data.average_response_hours !== null && <p className="card">Average recruiter reply time was {report.data.average_response_hours} hours across matched conversations.</p>}
      {kind === "campaigns" && <section className="card"><h2>Campaign comparison</h2>{report.data.campaign_performance.length ?
        <div style={{ height: 280, minWidth: 0 }}><ResponsiveContainer><BarChart data={report.data.campaign_performance}>
          <CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} /><Tooltip />
          <Bar dataKey="accepted" name="Provider accepted" fill="var(--primary)" />
          <Bar dataKey="replies" name="Replies" fill="var(--success)" />
          <Bar dataKey="failed" name="Failed or uncertain" fill="var(--danger)" />
        </BarChart></ResponsiveContainer></div> : <Empty>No campaigns to compare.</Empty>}</section>}
      <div className="grid-two"><CountChart title="Weekly outreach" data={report.data.weekly_outreach} />
        <CountChart title="Monthly applications" data={report.data.monthly_applications} /></div>
      <section className="card"><h2>Application status</h2>{Object.keys(report.data.application_status).length ? <div style={{ height: 280, minWidth: 0 }}>
        <ResponsiveContainer><BarChart data={Object.entries(report.data.application_status).map(([name, total]) => ({ name, total }))}>
          <CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} />
          <YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="total" fill="var(--primary)" radius={[4, 4, 0, 0]} />
        </BarChart></ResponsiveContainer></div> : <Empty>Application statuses appear as you add and update records.</Empty>}</section>
    </>}
  </>;
}

function CountChart({ title, data }: { title: string; data: { name: string; total: number }[] }) {
  return <section className="card"><h2>{title}</h2>{data.some((item) => item.total) ?
    <div style={{ height: 220, minWidth: 0 }}><ResponsiveContainer><BarChart data={data}>
      <CartesianGrid stroke="var(--line)" vertical={false} /><XAxis dataKey="name" tick={{ fontSize: 11 }} />
      <YAxis allowDecimals={false} /><Tooltip /><Bar dataKey="total" name={title} fill="var(--primary)" />
    </BarChart></ResponsiveContainer></div> : <Empty>No recorded activity yet.</Empty>}</section>;
}
