"use client";

import { useState } from "react";
import { FileText, Upload } from "lucide-react";
import { api, send } from "@/lib/api";
import { useAction, useData, type Document, type Settings, type Template } from "@/lib/data";
import { Feedback, Fields } from "./forms";
import { Button } from "./ui/button";
import { Empty, Heading, QueryStatus } from "./states";

const categories = ["Internship application", "Full-time application", "Referral request", "Recruiter introduction",
  "Follow-up", "Interview confirmation", "Thank-you email", "Custom"];

export function TemplatesPage() {
  const result = useData<Template[]>("/templates");
  const settings = useData<Settings>("/settings");
  const action = useAction();
  const [selected, setSelected] = useState<Template>();
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  function edit(template?: Template) {
    setSelected(template);
    setSubject(template?.subject ?? "Application for {{JOB_ROLE}} — {{COMPANY_NAME}}");
    setBody(template?.body ?? "Hello {{HR_NAME}},\n\nI’m writing to express my interest in {{JOB_ROLE}} at {{COMPANY_NAME}}.\n\nThank you,\n{{CANDIDATE_NAME}}");
  }
  return <><Heading title="Email Templates" detail="Save reusable drafts with fields for recruiters and roles." action={<Button onClick={() => edit()}>New template</Button>} />
    <div className="grid-two"><section className="card"><h2>Saved templates</h2><QueryStatus pending={result.isPending} error={result.error} />
      {result.data && (result.data.length ? result.data.map((row) => <div className="resource-row" key={row.id}>
        <div><strong>{row.name}</strong><br /><small>{settings.data?.preferences.default_template === row.id ? "Default · " : ""}{row.category}</small></div>
        <Button variant="outline" onClick={() => edit(row)}>Edit</Button></div>) : <Empty>Save a template to use in a campaign.</Empty>)}
    </section><section className="card"><h2>{selected ? "Edit template" : "New template"}</h2>
      <form key={selected?.id ?? "new"} onSubmit={async (event) => {
        event.preventDefault();
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        const row = await action.run(() => send<Template>(selected ? "/templates/" + selected.id : "/templates",
          { ...fields, subject, body }, selected ? "PUT" : "POST"), "Template saved.");
        if (row) edit(row);
      }}><Fields fields={[{ key: "name", label: "Name", required: true }, { key: "category", label: "Category", options: categories }]} values={selected} />
      <label>Subject<input required value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
      <label>Body<textarea required value={body} onChange={(event) => setBody(event.target.value)} /></label>
      <small>{"{{HR_NAME}} · {{COMPANY_NAME}} · {{JOB_ROLE}} · {{CANDIDATE_NAME}} · {{CANDIDATE_EMAIL}} · {{CANDIDATE_PHONE}} · {{RESUME_LINK}}"}</small>
      {(subject || body) && <details><summary>Preview template</summary><strong>{subject}</strong><p className="prewrap">{body}</p></details>}
      <Feedback action={action} /><div className="actions"><Button type="submit" disabled={action.busy}>Save template</Button>
        <Button variant="outline" disabled={!body || action.busy} onClick={async () => {
          const output = await action.run(() => send<{ output: string }>("/ai", { operation: "rewrite", prompt: "Improve this template and keep every template variable intact:\n" + body }));
          if (output) setBody(output.output);
        }}>Improve with AI</Button>
        {selected && <><Button variant="outline" disabled={action.busy} onClick={async () => {
          const copy = await action.run(() => send<Template>("/templates", { name: selected.name + " copy", category: selected.category, subject, body }), "Template duplicated.");
          if (copy) edit(copy);
        }}>Duplicate</Button><Button variant="outline" disabled={!settings.data || action.busy} onClick={() => settings.data && void action.run(() =>
          send("/settings", { ...settings.data!.preferences, default_template: selected.id }, "PUT"), "Default updated.")}>Set default</Button>
        <Button variant="ghost" disabled={action.busy} onClick={() => {
          if (window.confirm("Delete this template?")) void action.run(async () => {
            await api("/templates/" + selected.id, { method: "DELETE" }); edit();
          }, "Template deleted.");
        }}>Delete</Button></>}
      </div></form>
    </section></div>
  </>;
}

export function ResumesPage() {
  const result = useData<Document[]>("/resumes");
  const settings = useData<Settings>("/settings");
  const action = useAction();
  const [editing, setEditing] = useState<Document>();
  const [share, setShare] = useState<{ id: string; url: string }>();
  return <><Heading title="Resume Library" detail="Store private resumes and supporting application documents." />
    <div className="grid-two"><section className="card"><h2>Documents</h2><QueryStatus pending={result.isPending} error={result.error} />
      {result.data && (result.data.length ? result.data.map((row) => <div className="resource-row" key={row.id}><FileText size={18} />
        <div><strong>{row.name}</strong><br /><small>{row.category || "Uncategorized"} · v{row.version} · {Math.ceil(row.size / 1024)} KB{settings.data?.preferences.default_resume === row.id ? " · Default" : ""}</small></div>
        <Button variant="outline" onClick={() => setEditing(row)}>Manage</Button></div>) : <Empty>Upload a PDF or DOCX to attach in MailPilot.</Empty>)}
    </section><section className="card"><h2>{editing ? "Manage document" : "Upload document"}</h2>
      {editing && <form key={editing.id} onSubmit={async (event) => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(event.currentTarget));
        const output = await action.run(() => send<Document>("/resumes/" + editing.id, data, "PUT"), "Document saved.");
        if (output) setEditing(output);
      }}>
        <Fields fields={[{ key: "name", label: "File name", required: true }, { key: "category", label: "Category" }]} values={editing} />
        <div className="actions"><Button type="submit" disabled={action.busy}>Save</Button>
          <a className="button outline" href={"/api/resumes/" + editing.id + "/download"}>Download</a>
          {editing.media_type === "application/pdf" && <a className="button outline" href={"/api/resumes/" + editing.id + "/download?preview=true"} target="_blank" rel="noreferrer">Preview PDF</a>}
          <Button variant="outline" disabled={!settings.data || action.busy} onClick={() => settings.data && void action.run(() =>
            send("/settings", { ...settings.data!.preferences, default_resume: editing.id }, "PUT"), "Default updated.")}>Set default</Button>
          <Button variant="ghost" disabled={action.busy} onClick={() => {
            if (window.confirm("Archive this document?")) void action.run(async () => {
              await api("/resumes/" + editing.id, { method: "DELETE" }); setEditing(undefined);
            }, "Document archived.");
          }}>Archive</Button><Button variant="ghost" onClick={() => setEditing(undefined)}>Close</Button>
        </div>
        <div className="actions"><Button variant="outline" disabled={action.busy} onClick={async () => {
          if (!window.confirm("Create a three-day download link? Anyone with the link can access this file until it expires.")) return;
          const result = await action.run(() => send<{ url: string }>("/resumes/" + editing.id + "/share", { confirm: true, hours: 72 }), "Share link created.");
          if (result) setShare({ id: editing.id, url: result.url });
        }}>Create expiring share link</Button></div>
        {share?.id === editing.id && <label>Share link<input readOnly value={share.url} onFocus={(event) => event.currentTarget.select()} /></label>}
        </form>}
      <form key={"upload-" + (editing?.id ?? "new")} onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const data = new FormData(form);
        if (editing) data.set("previous_id", editing.id);
        const row = await action.run(() => api<Document>("/resumes", { method: "POST", body: data }), "Document uploaded.");
        if (row) { form.reset(); setEditing(row); }
      }}><label>{editing ? "Upload new version" : "Private PDF or DOCX"}<input type="file" name="file" accept=".pdf,.docx" required /></label>
        <label>Category<input name="category" defaultValue={editing?.category ?? ""} /></label>
        <div><Button type="submit" disabled={action.busy}><Upload size={16} /> Upload</Button></div>
      </form><Feedback action={action} />
    </section></div>
  </>;
}
