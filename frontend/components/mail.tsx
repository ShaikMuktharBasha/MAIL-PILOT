"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Archive, Bold, Check, Italic, List, Mail, Plus, RefreshCw, Sparkles, Star, Trash2 } from "lucide-react";
import { api, formatDate, send } from "@/lib/api";
import { useAction, useData, type Accounts, type Document, type Message } from "@/lib/data";
import { Checks, Feedback, Table } from "./forms";
import { Button } from "./ui/button";
import { Empty, Heading, QueryStatus } from "./states";

const folders = [["inbox", "Inbox"], ["sent", "Sent"], ["draft", "Drafts"], ["scheduled", "Scheduled"],
  ["archive", "Archive"], ["starred", "Starred"], ["important", "Important"], ["trash", "Trash"], ["spam", "Spam"], ["simulated", "Simulated"]];
const categories = ["General", "Recruiters", "Internship Opportunities", "Job Opportunities", "Interviews", "Assessments", "Offers", "Personal"];
const titleFor = (key: string) => folders.find(([name]) => name === key)?.[1] ?? "Inbox";

export function MailList({ initial }: { initial: string }) {
  const [folder, setFolder] = useState(initial);
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [unread, setUnread] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const action = useAction();
  const list = useData<Message[]>("/messages?folder=" + folder + "&q=" + encodeURIComponent(q) + "&offset=" + page * 30 + "&unread=" + unread);
  const accounts = useData<Accounts>("/accounts");
  async function bulk(next: "archive" | "trash") {
    if (next === "trash" && !window.confirm("Move selected messages to Trash?")) return;
    await action.run(async () => {
      for (const id of selected) await send("/messages/" + id, { folder: next }, "PATCH");
      setSelected([]);
    }, "Messages updated.");
  }
  return <><Heading title={titleFor(folder)} detail="Search and manage messages across connected mailboxes." action={<div className="actions">
    <Button variant="outline" disabled={action.busy || !accounts.data?.accounts.length} onClick={() => void action.run(async () => {
      for (const account of accounts.data!.accounts) await send("/accounts/" + account.id + "/sync", {});
    }, "Connected mailboxes synced.")}><RefreshCw size={15} /> Sync mail</Button>
    <Link className="button default" href="/workspace/compose"><Plus size={16} /> Compose</Link>
  </div>} />
    <section className="card">
      <div className="actions">{folders.map(([key, name]) => <Button key={key} variant={folder === key ? "default" : "ghost"} onClick={() => {
        setFolder(key); setPage(0); setSelected([]);
      }}>{name}</Button>)}</div>
      <div className="form-grid"><label>Search messages<input value={q} onChange={(event) => {
        setQuery(event.target.value); setPage(0); setSelected([]);
      }} placeholder="Subject, email, or text" /></label>
        <label className="check"><input type="checkbox" checked={unread} onChange={(event) => { setUnread(event.target.checked); setPage(0); setSelected([]); }} /> Unread only</label></div>
      {!!selected.length && <div className="actions"><span>{selected.length} selected</span><Button variant="outline" disabled={action.busy} onClick={() => void bulk("archive")}><Archive size={15} /> Archive</Button>
        <Button variant="outline" disabled={action.busy} onClick={() => void bulk("trash")}><Trash2 size={15} /> Trash</Button></div>}
      <Feedback action={action} /><QueryStatus pending={list.isPending} error={list.error} />
      {list.data && (list.data.length ? <Table columns={["Select", "From / To", "Subject", "Category", "Time"]}>
        {list.data.map((row) => <tr key={row.id}><td><input aria-label={"Select " + row.subject} type="checkbox" checked={selected.includes(row.id)} onChange={(event) =>
          setSelected(event.target.checked ? [...selected, row.id] : selected.filter((item) => item !== row.id))} /></td>
          <td>{row.folder === "sent" ? row.recipients.join(", ") : row.sender || row.recipients.join(", ")}</td>
          <td><Link href={"/workspace/" + (row.folder === "draft" ? "compose/" : "messages/") + row.id}>{row.subject || "(No subject)"}</Link>{!row.read && " •"}{row.starred && " ★"}</td>
          <td><span className="chip">{row.category}</span></td><td><small>{formatDate(row.scheduled_at ?? row.created_at)}</small></td></tr>)}</Table> :
        <Empty>{q ? "No messages match this search." : <>No messages in this folder. {!accounts.data?.accounts.length && <Link href="/workspace/settings/accounts">Connect a mailbox</Link>}</>}</Empty>)}
      <div className="actions"><Button variant="outline" disabled={!page} onClick={() => { setPage(page - 1); setSelected([]); }}>Previous</Button>
        <Button variant="outline" disabled={(list.data?.length ?? 0) < 30} onClick={() => { setPage(page + 1); setSelected([]); }}>Next</Button></div>
    </section>
  </>;
}

export function MessagePage({ id }: { id: string }) {
  const result = useData<Message>("/messages/" + id);
  const attachments = useData<{ name: string; href: string }[]>("/messages/" + id + "/attachments", !!result.data);
  const action = useAction();
  const router = useRouter();
  const [output, setOutput] = useState("");
  const row = result.data;
  const patch = (values: unknown) => action.run(() => send("/messages/" + id, values, "PATCH"), "Message updated.");
  async function assist(operation: "summarize" | "reply") {
    const value = await action.run(() => send<{ output: string }>("/ai", { operation, message_id: id,
      prompt: operation === "summarize" ? "Summarize the discussion, next steps, and deadlines." : "Suggest a short, professional reply." }));
    if (value) setOutput(value.output);
  }
  return <><Heading title={row?.subject || "Message Details"} detail={row ? "From " + row.sender : undefined} />
    <QueryStatus pending={result.isPending} error={result.error} />{row && <>
      <section className="card"><div className="actions"><span className="chip">{row.folder}</span><small>{formatDate(row.created_at)}</small></div>
        {row.related_application && <p>Application <Link className="chip" href={"/workspace/applications/" + row.related_application.id}>
          {row.related_application.title} · {row.related_application.company}</Link></p>}
        <p>To {row.recipients.join(", ")}</p>{!!row.cc.length && <p>CC {row.cc.join(", ")}</p>}
        <div className="actions">
          {row.folder === "scheduled" ? <Button variant="outline" onClick={() => {
            if (window.confirm("Cancel this scheduled message?")) void action.run(async () => {
              await api("/messages/" + id, { method: "DELETE" }); router.replace("/workspace/scheduled");
            });
          }}>Cancel scheduled message</Button> : <>
            <Button variant="outline" onClick={() => void patch({ read: !row.read })}>{row.read ? <Mail size={15} /> : <Check size={15} />}{row.read ? "Mark unread" : "Mark read"}</Button>
            <Button variant="outline" onClick={() => void patch({ starred: !row.starred })}><Star size={15} />{row.starred ? "Unstar" : "Star"}</Button>
            <Button variant="outline" onClick={() => void patch({ folder: row.folder === "archive" || row.folder === "trash" ? "inbox" : "archive" })}><Archive size={15} />
              {row.folder === "archive" || row.folder === "trash" ? "Move to inbox" : "Archive"}</Button>
            {row.folder !== "trash" && <Button variant="ghost" onClick={() => { if (window.confirm("Move this message to Trash?")) void patch({ folder: "trash" }); }}><Trash2 size={15} /> Trash</Button>}
          </>}
        </div>
        <label>Category<select value={categories.includes(row.category) ? row.category : "General"} onChange={(event) => void patch({ category: event.target.value })}>
          {categories.map((category) => <option key={category}>{category}</option>)}</select></label>
        <Feedback action={action} />
        {row.error && <p className="feedback error">{row.error}</p>}
        <div className="message-body prewrap">{row.body || "(Empty message)"}</div>
        <QueryStatus error={attachments.error} />
        {attachments.data?.map((item) => <a className="button outline" key={item.href} href={item.href}>{item.name}</a>)}
      </section>
      <div className="grid-two"><section className="card"><h2>Conversation history</h2>
        {row.thread?.length ? row.thread.map((entry) => <details key={entry.id}><summary>{entry.sender} · {formatDate(entry.created_at)}</summary><p className="prewrap">{entry.body}</p></details>) : <Empty>No other synced messages in this conversation.</Empty>}
      </section><section className="card"><h2>AI assistant</h2>
        <div className="actions"><Button variant="outline" disabled={action.busy} onClick={() => void assist("summarize")}>Summarize</Button>
          <Button variant="outline" disabled={action.busy} onClick={() => void assist("reply")}>Suggest reply</Button></div>
        {output && <label>Editable output<textarea value={output} onChange={(event) => setOutput(event.target.value)} /></label>}
      </section></div>
    </>}</>;
}

export function ComposePage({ id }: { id?: string }) {
  const draft = useData<Message>("/messages/" + id, !!id);
  return <><Heading title={id ? "Edit Draft" : "Compose"} detail="Draft and review your message before sending." />
    {id ? <><QueryStatus pending={draft.isPending} error={draft.error} />{draft.data && <Composer key={id} draft={draft.data} />}</> : <Composer />}</>;
}

function Composer({ draft }: { draft?: Message }) {
  const action = useAction();
  const accounts = useData<Accounts>("/accounts");
  const documents = useData<Document[]>("/resumes");
  const [body, setBody] = useState(draft?.body ?? "");
  const [rich, setRich] = useState(draft?.body_format === "markdown");
  const [preview, setPreview] = useState("");
  const editor = useRef<HTMLTextAreaElement>(null);
  const [subject, setSubject] = useState(draft?.subject ?? "");
  const [selected, setSelected] = useState(draft?.attachment_ids ?? []);
  const [confirm, setConfirm] = useState(false);
  const [intent, setIntent] = useState("draft");
  const [live, setLive] = useState(false);
  const [tone, setTone] = useState("professional");
  const [saved, setSaved] = useState(draft?.id);
  const [finished, setFinished] = useState(false);
  const recipients = (value: FormDataEntryValue | null) => String(value ?? "").split(/[;,\s]+/).filter(Boolean);
  function insertFormat(before: string, after = "") {
    const input = editor.current;
    if (!input) return;
    const start = input.selectionStart;
    const end = input.selectionEnd;
    setBody(body.slice(0, start) + before + body.slice(start, end) + after + body.slice(end));
    setPreview(""); setRich(true); setConfirm(false);
    requestAnimationFrame(() => { input.focus(); input.setSelectionRange(start + before.length, end + before.length); });
  }
  return <section className="card wizard"><form onSubmit={async (event) => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const schedule = String(fields.get("scheduled_at") ?? "");
    const output = await action.run(() => send<Message>(saved ? "/messages/" + saved : "/messages", {
      account_id: fields.get("account_id") || null, recipients: recipients(fields.get("recipients")),
      cc: recipients(fields.get("cc")), bcc: recipients(fields.get("bcc")), subject, body, body_format: rich ? "markdown" : "plain", attachment_ids: selected,
      mode: live ? "live" : "sandbox", action: intent, confirm, scheduled_at: schedule ? new Date(schedule).toISOString() : null,
    }, saved ? "PUT" : "POST"), intent === "draft" || intent === "provider_draft" ? "Draft saved." : "Message submission accepted.");
    if (output) { setSaved(output.id); setFinished(intent === "send" || intent === "schedule"); setConfirm(false); }
  }}>
    <div className="form-grid"><label>From<select name="account_id" defaultValue={draft?.account_id ?? ""} required={live || intent === "provider_draft"}>
      <option value="">Choose a mailbox</option>{accounts.data?.accounts.map((account) => <option value={account.id} key={account.id}>{account.email}</option>)}
    </select></label><label>To<input name="recipients" defaultValue={draft?.recipients.join(", ")} required={intent !== "draft"} placeholder="name@example.com" /></label>
      <label>CC<input name="cc" defaultValue={draft?.cc?.join(", ")} /></label><label>BCC<input name="bcc" defaultValue={draft?.bcc?.join(", ")} /></label></div>
    <label>Subject<input maxLength={500} required={intent !== "draft"} value={subject} onChange={(event) => { setSubject(event.target.value); setConfirm(false); }} /></label>
    <div className="actions"><Button variant="ghost" aria-label="Bold text" onClick={() => insertFormat("**", "**")}><Bold size={15} /></Button>
      <Button variant="ghost" aria-label="Italic text" onClick={() => insertFormat("*", "*")}><Italic size={15} /></Button>
      <Button variant="ghost" aria-label="Start a bulleted list" onClick={() => insertFormat("\n- ")}><List size={15} /></Button>
      <label className="check"><input type="checkbox" checked={rich} onChange={(event) => { setRich(event.target.checked); setConfirm(false); }} /> Format with Markdown</label></div>
    <label>Message<textarea ref={editor} maxLength={100000} required={intent !== "draft"} value={body}
      onChange={(event) => { setBody(event.target.value); setConfirm(false); setPreview(""); }} /></label>
    <div className="actions"><label>AI tone<select value={tone} onChange={(event) => setTone(event.target.value)}><option>professional</option><option>formal</option><option>concise</option><option>grammar correction</option></select></label>
      <Button variant="outline" disabled={action.busy || (!subject && !body)} onClick={async () => {
        const output = await action.run(() => send<{ output: string }>("/ai", {
          operation: body ? "rewrite" : "generate", prompt: "Write or improve just the body. Tone: " + tone + "\nSubject: " + subject + "\nDraft: " + body,
        }));
        if (output) { setBody(output.output); setConfirm(false); setPreview(""); }
      }}><Sparkles size={15} /> Draft with AI</Button></div>
    <div><h2>Attachments</h2><Checks items={(documents.data ?? []).map((item) => ({ id: item.id, label: item.name }))} selected={selected} onChange={(value) => { setSelected(value); setConfirm(false); }} />
      {!documents.data?.length && <Link className="button ghost" href="/workspace/resumes">Open document library</Link>}</div>
    <div className="form-grid"><label>Action<select value={intent} onChange={(event) => { setIntent(event.target.value); setConfirm(false); }}>
      <option value="draft">Save MailPilot draft</option><option value="provider_draft">Save provider draft</option><option value="send">Send</option><option value="schedule">Schedule</option>
    </select></label><label>Delivery mode<select value={live ? "live" : "sandbox"} onChange={(event) => { setLive(event.target.value === "live"); setConfirm(false); }}>
      <option value="sandbox">Sandbox simulation</option><option value="live" disabled={accounts.data?.sandbox !== false}>Live email</option></select></label>
      {intent === "schedule" && <label>Delivery time<input required type="datetime-local" name="scheduled_at" /></label>}</div>
    <details onToggle={async (event) => {
      if (event.currentTarget.open && rich && !preview) {
        const value = await action.run(() => send<{ html: string }>("/messages/preview", { body }), "", false);
        if (value) setPreview(value.html);
      }
    }}><summary>Preview message</summary><div className="message-body"><strong>{subject}</strong>
      {rich && preview ? <iframe title="Formatted message" sandbox="" srcDoc={preview} className="message-preview-frame" /> :
        <p className="prewrap">{body}</p>}</div></details>
    {(intent === "send" || intent === "schedule") && <label className="check"><input type="checkbox" checked={confirm} onChange={(event) => setConfirm(event.target.checked)} /> I approve this message for {live ? "live delivery" : "simulation"}.</label>}
    <Feedback action={action} />
    <div className="actions"><Button type="submit" disabled={finished || action.busy || (["send", "schedule"].includes(intent) && !confirm)}>{intent === "send" ? "Confirm send" : intent === "schedule" ? "Confirm schedule" : "Save draft"}</Button>
      {finished && saved && <Link className="button outline" href={"/workspace/messages/" + saved}>View message status</Link>}</div>
  </form></section>;
}
