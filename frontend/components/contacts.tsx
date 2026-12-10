"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, send } from "@/lib/api";
import { useAction, useData, type Contact } from "@/lib/data";
import { Feedback, Fields, Table, type Field } from "./forms";
import { Button } from "./ui/button";
import { Empty, Heading, QueryStatus } from "./states";

const fields: Field[] = [
  { key: "name", label: "Full name" }, { key: "email", label: "Email", type: "email", required: true },
  { key: "company", label: "Company" }, { key: "role", label: "Job title" },
  { key: "industry", label: "Industry" }, { key: "location", label: "Location" },
  { key: "website", label: "Company website" }, { key: "linkedin", label: "LinkedIn" },
  { key: "source", label: "Source" }, { key: "tags", label: "Tags" }, { key: "notes", label: "Notes", type: "textarea" },
];
type Details = Contact & { campaigns: { id: string; campaign_id: string; subject: string; status: string }[];
  applications: { id: string; title: string; status: string }[]; messages: { id: string; subject: string }[] };

export function ContactsPage({ id }: { id?: string }) {
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const list = useData<Contact[]>("/contacts?q=" + encodeURIComponent(query) + "&offset=" + page * 50, !id);
  const detail = useData<Details>("/contacts/" + id, !!id);
  const router = useRouter();
  const action = useAction();
  const row = detail.data;
  return <><Heading title={id ? row?.name || row?.email || "Contact details" : "HR Contacts"} detail={row?.company || (!id ? "Manage recruiters and hiring teams for outreach." : undefined)}
    action={id ? undefined : <div className="actions"><a className="button ghost" href="/api/contacts/export.csv">Export CSV</a>
      <Link className="button outline" href="/workspace/contacts/import">Import contacts</Link><Button onClick={() => setAdding(!adding)}>Add contact</Button></div>} />
    {id && <QueryStatus pending={detail.isPending} error={detail.error} />}
    {(adding || row) && <section className="card"><h2>{row ? "Contact information" : "New contact"}</h2>
      <form key={row?.id || "new"} onSubmit={async (event) => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(event.currentTarget));
        const output = await action.run(() => send<Contact>(id ? "/contacts/" + id : "/contacts", values, id ? "PUT" : "POST"), "Contact saved.");
        if (output) setAdding(false);
      }}>
        <Fields fields={fields} values={row && { ...row.details, name: row.name, email: row.email, company: row.company, role: row.role }} />
        <div className="actions"><Button type="submit" disabled={action.busy}>Save contact</Button>
          {row ? <Button variant="outline" disabled={action.busy} onClick={() => {
            if (window.confirm("Delete this contact?")) void action.run(async () => {
              await api("/contacts/" + id, { method: "DELETE" }); router.replace("/workspace/contacts");
            });
          }}>Delete</Button> : <Button variant="ghost" onClick={() => setAdding(false)}>Cancel</Button>}</div>
      </form></section>}
    <Feedback action={action} />
    {!id && <section className="card"><label>Search contacts<input value={query} onChange={(event) => {
      setQuery(event.target.value); setPage(0);
    }} placeholder="Name, email, role, or company" /></label>
      <QueryStatus pending={list.isPending} error={list.error} />
      {list.data && (list.data.length ? <Table columns={["Name", "Company", "Role", "Email", "Tags"]}>
        {list.data.map((item) => <tr key={item.id}><td><Link href={"/workspace/contacts/" + item.id}>{item.name || item.email}</Link></td>
          <td>{item.company}</td><td>{item.role}</td><td>{item.email}</td><td>{item.details.tags}</td></tr>)}</Table> :
        <Empty>{query ? "No matching contacts." : "Add a contact or import a spreadsheet."}</Empty>)}
      <div className="actions"><Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button variant="outline" disabled={(list.data?.length ?? 0) < 50} onClick={() => setPage(page + 1)}>Next</Button></div>
    </section>}
    {row && <div className="grid-two">
      <section className="card"><h2>Campaign history</h2>{row.campaigns.length ? row.campaigns.map((item) =>
        <Link key={item.id} href={"/workspace/campaigns/" + item.campaign_id}>{item.subject} · {item.status}</Link>) : <Empty>No campaign activity.</Empty>}</section>
      <section className="card"><h2>Applications and messages</h2>{row.applications.map((item) =>
        <Link key={item.id} href={"/workspace/applications/" + item.id}>{item.title} · {item.status}</Link>)}{row.messages.map((item) =>
        <Link key={item.id} href={"/workspace/messages/" + item.id}>{item.subject}</Link>)}{!row.applications.length && !row.messages.length && <Empty>No linked applications or messages.</Empty>}</section>
    </div>}
  </>;
}

type Inspection = { columns: string[]; rows: { line: number; values: string[] }[]; total: number; fields: string[] };
type Report = { id?: string; total: number; valid: number; imported: number; rejected: { email: string; reason: string; line: number }[] };

export function ImportPage() {
  const [file, setFile] = useState<File>();
  const [inspection, setInspection] = useState<Inspection>();
  const [mapping, setMapping] = useState<Record<string, number>>({});
  const [report, setReport] = useState<Report>();
  const history = useData<{ id: string; report: Report }[]>("/imports");
  const action = useAction();
  async function review(confirm: boolean) {
    if (!file) return;
    const data = new FormData();
    data.set("file", file); data.set("mapping", JSON.stringify(mapping)); data.set("confirm", String(confirm));
    const output = await action.run(() => api<Report>("/imports", { method: "POST", body: data }), confirm ? "Import saved." : "");
    if (output) setReport(output);
  }
  return <><Heading title="Import Contacts" detail="Upload a CSV or XLSX, map its columns, then confirm the valid records." />
    <section className="card"><form onSubmit={async (event) => {
      event.preventDefault();
      if (!file) return;
      const data = new FormData(); data.set("file", file);
      const output = await action.run(() => api<Inspection>("/imports/inspect", { method: "POST", body: data }));
      if (!output) return;
      const recognized: Record<string, number> = {};
      output.columns.forEach((column, index) => {
        const normalized = column.trim().toLowerCase();
        const key = fields.find((field) => field.label.toLowerCase() === normalized)?.key ?? normalized.replace("email address", "email");
        if (output.fields.includes(key) && !(key in recognized)) recognized[key] = index;
      });
      setInspection(output); setMapping(recognized); setReport(undefined);
    }}><label>Spreadsheet<input required type="file" accept=".csv,.xlsx" onChange={(event) => {
      setFile(event.target.files?.[0]); setInspection(undefined); setReport(undefined);
    }} /></label><div><Button type="submit" disabled={action.busy}>Read spreadsheet</Button></div></form><Feedback action={action} /></section>
    {inspection && <section className="card"><h2>Map columns</h2><p>{inspection.total} rows found. Previewing {inspection.rows.length}.</p>
      <Table columns={["Row", ...inspection.columns]}>{inspection.rows.map((row) => <tr key={row.line}><td>{row.line}</td>
        {inspection.columns.map((_, index) => <td key={index}>{row.values[index]}</td>)}</tr>)}</Table>
      <div className="form-grid">{inspection.fields.map((field) => <label key={field}>{fields.find((item) => item.key === field)?.label ?? field}
        <select value={mapping[field] ?? ""} onChange={(event) => {
          const next = { ...mapping };
          if (event.target.value !== "") next[field] = Number(event.target.value); else delete next[field];
          setMapping(next); setReport(undefined);
        }}><option value="">Skip</option>{inspection.columns.map((column, index) => <option value={index} key={index}>{column || "Column " + (index + 1)}</option>)}</select>
      </label>)}</div><div><Button disabled={action.busy || !("email" in mapping)} onClick={() => void review(false)}>Validate rows</Button></div></section>}
    {report && <section className="card"><h2>{report.id ? "Import complete" : "Validation results"}</h2>
      <p>{report.valid} valid · {report.rejected.length} rejected · {report.imported} saved</p>
      {!!report.rejected.length && <Table columns={["Row", "Email", "Reason"]}>{report.rejected.slice(0, 50).map((row) =>
        <tr key={row.line}><td>{row.line}</td><td>{row.email}</td><td>{row.reason}</td></tr>)}</Table>}
      <div>{report.id ? <a className="button outline" href={"/api/imports/" + report.id + "/rejected.csv"}>Download rejected rows</a> :
        <Button disabled={action.busy || !report.valid} onClick={() => void review(true)}>Confirm import of {report.valid} contacts</Button>}</div>
    </section>}
    <section className="card"><h2>Import history</h2><QueryStatus pending={history.isPending} error={history.error} />
      {history.data && (history.data.length ? <Table columns={["Imported", "Rejected", "Report"]}>{history.data.map((run) =>
        <tr key={run.id}><td>{run.report.imported}</td><td>{run.report.rejected.length}</td><td><a href={"/api/imports/" + run.id + "/rejected.csv"}>Download CSV</a></td></tr>)}</Table> : <Empty>No imports yet.</Empty>)}</section>
  </>;
}
