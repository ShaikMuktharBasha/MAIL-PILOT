"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { formatDate, send } from "@/lib/api";
import { localTime, useAction, useData, type Accounts } from "@/lib/data";
import { Feedback, Fields, Table, type Field } from "./forms";
import { Empty, Heading, QueryStatus } from "./states";
import { Button } from "./ui/button";

const statuses = ["Interested", "Not Applied", "Applied", "Email Sent", "HR Responded", "Assessment Received",
  "Interview Scheduled", "Interview Completed", "Offer Received", "Rejected", "No Response"];
type Application = { id: string; company: string; title: string; recruiter: string; email: string; notes: string;
  status: string; interview_at?: string; created_at: string; duplicate_warning?: boolean; followups?: Followup[];
  history?: { id: string; action: string; created_at: string }[] };
type Followup = { id: string; application_id: string; company?: string; email?: string; due_at: string;
  subject: string; body: string; status: string; sequence: number };
const unanswered = new Set(["Applied", "Email Sent", "No Response"]);
const fields: Field[] = [
  { key: "company", label: "Company", required: true }, { key: "title", label: "Job title", required: true },
  { key: "recruiter", label: "Recruiter" }, { key: "email", label: "Recruiter email", type: "email" },
  { key: "status", label: "Status", options: statuses }, { key: "interview_at", label: "Interview time", type: "datetime-local" },
  { key: "notes", label: "Notes", type: "textarea" },
];

export function ApplicationsPage({ id }: { id?: string }) {
  const router = useRouter();
  const action = useAction();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(0);
  const [view, setView] = useState("Table");
  const [creating, setCreating] = useState(false);
  const list = useData<Application[]>("/applications?q=" + encodeURIComponent(query) + "&status=" + encodeURIComponent(status) + "&offset=" + page * 60, !id);
  const detail = useData<Application>("/applications/" + id, !!id);
  const row = detail.data;
  return <><Heading title={id ? row?.title ?? "Application Details" : "Application Tracker"} detail={row?.company ?? "Track recruiters, interviews, and decisions."}
    action={id ? <Link className="button outline" href="/workspace/applications">All applications</Link> :
      <div className="actions"><a className="button outline" href="/api/applications/export.csv">Export CSV</a><Button onClick={() => setCreating(!creating)}>Add application</Button></div>} />
    {id && <QueryStatus pending={detail.isPending} error={detail.error} />}
    {(row || creating) && <section className="card"><h2>{row ? "Application information" : "New application"}</h2>
      <form key={row?.id ?? "new"} onSubmit={async (event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(event.currentTarget));
        const saved = await action.run(() => send<Application>(id ? "/applications/" + id : "/applications", {
          ...data, interview_at: data.interview_at ? new Date(String(data.interview_at)).toISOString() : null,
        }, id ? "PUT" : "POST"), "Application saved.");
        if (saved && !id) {
          if (saved.duplicate_warning) window.alert("A similar application already exists. This application was also saved.");
          router.push("/workspace/applications/" + saved.id);
        }
      }}><Fields fields={fields} values={row && { ...row, interview_at: localTime(row.interview_at) }} />
        <div className="actions"><Button type="submit" disabled={action.busy}>Save application</Button>
          {!row && <Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button>}</div>
      </form><Feedback action={action} /></section>}
    {!id && <section className="card">
      <div className="form-grid"><label>Search<input value={query} onChange={(event) => { setPage(0); setQuery(event.target.value); }} placeholder="Company, title, or recruiter" /></label>
        <label>Status<select value={status} onChange={(event) => { setPage(0); setStatus(event.target.value); }}><option value="">All statuses</option>
          {statuses.map((value) => <option key={value}>{value}</option>)}</select></label></div>
      <div className="actions">{["Table", "Kanban", "Timeline", "Calendar"].map((value) =>
        <Button key={value} variant={value === view ? "default" : "ghost"} onClick={() => setView(value)}>{value}</Button>)}</div>
      <QueryStatus pending={list.isPending} error={list.error} />
      {list.data && (!list.data.length ? <Empty>No applications in this view.</Empty> : view === "Kanban" ? <div className="kanban">
        {statuses.filter((status) => list.data!.some((item) => item.status === status)).map((status) => <div key={status}><h2>{status}</h2>
          {list.data!.filter((item) => item.status === status).map((item) => <Link className="card" key={item.id} href={"/workspace/applications/" + item.id}><strong>{item.title}</strong><small>{item.company}</small></Link>)}</div>)}
      </div> : view === "Calendar" ? <div className="form-stack">
        {list.data.filter((item) => item.interview_at).sort((a, b) => a.interview_at!.localeCompare(b.interview_at!)).map((item) =>
          <Link className="resource-row" key={item.id} href={"/workspace/applications/" + item.id}><strong>{formatDate(item.interview_at!)}</strong><span>{item.company} · {item.title}</span></Link>)}
        {!list.data.some((item) => item.interview_at) && <Empty>No interviews scheduled.</Empty>}
      </div> : <Table columns={["Company", "Role", "Status", view === "Timeline" ? "Added" : "Recruiter"]}>{list.data.map((item) =>
        <tr key={item.id}><td>{item.company}</td><td><Link href={"/workspace/applications/" + item.id}>{item.title}</Link></td><td><span className="chip">{item.status}</span></td>
          <td>{view === "Timeline" ? formatDate(item.created_at) : item.recruiter}</td></tr>)}</Table>)}
      <div className="actions"><Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button variant="outline" disabled={(list.data?.length ?? 0) < 60} onClick={() => setPage(page + 1)}>Next</Button></div>
    </section>}
    {row && <div className="grid-two"><section className="card"><h2>Application history</h2>
      {row.history?.length ? row.history.map((item) => <p key={item.id}>{item.action} · {formatDate(item.created_at)}</p>) : <Empty>No status events.</Empty>}</section>
      <section className="card"><h2>Follow-ups</h2>{row.followups?.length ? row.followups.map((item) => <p key={item.id}>{item.subject} · {item.status}</p>) : <Empty>No follow-ups yet.</Empty>}
        <Link className="button outline" href="/workspace/followups">Manage follow-ups</Link></section></div>}
  </>;
}

export function FollowupsPage() {
  const result = useData<Followup[]>("/followups");
  const applications = useData<Application[]>("/applications");
  const accounts = useData<Accounts>("/accounts");
  const action = useAction();
  const [selected, setSelected] = useState<Followup>();
  const [body, setBody] = useState("");
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState("sandbox");
  const [account, setAccount] = useState("");
  const [confirm, setConfirm] = useState(false);
  return <><Heading title="Follow-up Manager" detail="Review and approve follow-ups for unanswered applications." action={<Button onClick={() => { setCreating(true); setSelected(undefined); setBody(""); setConfirm(false); }}>New follow-up</Button>} />
    <div className="grid-two"><section className="card"><h2>Follow-up queue</h2><QueryStatus pending={result.isPending} error={result.error} />
      {result.data && (result.data.length ? result.data.map((item) => <div className="resource-row" key={item.id}>
        <div><strong>{item.subject}</strong><p className="muted">{item.company} · {formatDate(item.due_at)}</p><span className="chip">{item.status}</span></div>
        <Button variant="outline" onClick={() => { setSelected(item); setCreating(false); setBody(item.body); setConfirm(false); }}>Review</Button></div>) : <Empty>No follow-ups are scheduled.</Empty>)}
    </section><section className="card"><h2>{creating ? "New follow-up" : "Follow-up review"}</h2>
      {(creating || selected) ? <form key={selected?.id ?? "create"} onSubmit={async (event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const saved = await action.run(() => send<Followup>(selected ? "/followups/" + selected.id : "/followups", {
          application_id: selected?.application_id ?? data.get("application_id"), sequence: Number(data.get("sequence")),
          due_at: new Date(String(data.get("due_at"))).toISOString(), subject: data.get("subject"), body,
        }, selected ? "PUT" : "POST"), "Follow-up draft saved.");
        if (saved) { setSelected(saved); setCreating(false); setConfirm(false); }
      }}>
        {creating && <label>Application<select name="application_id" required><option value="">Select an unanswered application</option>
          {applications.data?.filter((item) => unanswered.has(item.status)).map((item) => <option key={item.id} value={item.id}>{item.company} · {item.title}</option>)}</select></label>}
        <fieldset disabled={!!selected && selected.status !== "pending"} className="form-stack">
          <label>Sequence<input type="number" min={1} max={20} name="sequence" defaultValue={selected?.sequence ?? 1} required /></label>
          <label>Due time<input name="due_at" type="datetime-local" defaultValue={localTime(selected?.due_at)} required onChange={() => setConfirm(false)} /></label>
          <label>Subject<input name="subject" maxLength={500} defaultValue={selected?.subject} required onChange={() => setConfirm(false)} /></label>
          <label>Message<textarea value={body} required onChange={(event) => { setBody(event.target.value); setConfirm(false); }} /></label></fieldset>
        {(!selected || selected.status === "pending") && <div className="actions"><Button type="submit" disabled={action.busy}>Save draft</Button>
          <Button variant="outline" disabled={action.busy || !body} onClick={async () => {
            const value = await action.run(() => send<{ output: string }>("/ai", { operation: "rewrite", prompt: "Improve this follow-up without adding details:\n" + body }));
            if (value) { setBody(value.output); setConfirm(false); }
          }}>Improve with AI</Button></div>}
      </form> : <Empty>Select a follow-up to review its content.</Empty>}
      {selected && (selected.status === "pending" || selected.status === "approved") && <>
        {selected.status === "pending" && <><label>Delivery mode<select value={mode} onChange={(event) => { setMode(event.target.value); setConfirm(false); }}>
          <option value="sandbox">Sandbox simulation</option><option value="live" disabled={accounts.data?.sandbox !== false}>Live email</option></select></label>
          <label>Sender<select value={account} onChange={(event) => { setAccount(event.target.value); setConfirm(false); }}>
            <option value="">Original campaign mailbox</option>{accounts.data?.accounts.map((item) => <option key={item.id} value={item.id}>{item.email}</option>)}</select></label>
          <label className="check"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} /> I approve the saved draft and scheduled time.</label></>}
        <div className="actions">{selected.status === "pending" && <Button disabled={action.busy || !confirm || body !== selected.body} onClick={async () => {
          const value = await action.run(() => send<Followup>("/followups/" + selected.id + "/approve", { confirm: true, mode, account_id: account || null }), "Follow-up approved.");
          if (value) setSelected(value);
        }}>Approve follow-up</Button>}
        <Button variant="outline" disabled={action.busy} onClick={async () => {
          if (!window.confirm("Cancel this follow-up?")) return;
          const value = await action.run(() => send<Followup>("/followups/" + selected.id + "/cancel", {}), "Follow-up cancelled.");
          if (value) setSelected(value);
        }}>Cancel follow-up</Button></div>
      </>}
      <Feedback action={action} />
    </section></div>
  </>;
}
