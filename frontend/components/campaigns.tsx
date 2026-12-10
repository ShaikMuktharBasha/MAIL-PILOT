"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowLeft, ArrowRight, Check, Plus } from "lucide-react";
import { formatDate, send } from "@/lib/api";
import { useAction, useData, type Accounts, type Contact, type Document, type Settings, type Template } from "@/lib/data";
import { Checks, Feedback, Table } from "./forms";
import { Empty, Heading, QueryStatus } from "./states";
import { Button } from "./ui/button";

type Recipient = { id: string; email: string; name: string; company: string; subject: string; body: string; status: string; reviewed_at?: string; issues: string[]; error?: string; personalization: string };
type Campaign = {
  id: string; name: string; role: string; subject: string; mode: string; status: string; sender?: string;
  counts: Record<string, number>; recipient_count: number; reviewed_count: number;
  interval_seconds: number; daily_limit: number; starts_at?: string; recipients: Recipient[]; documents: Document[];
  excluded?: { email: string; reason: string }[];
  personalization_pending: number; details: { category: string; industry: string; objective: string; description: string };
};
const steps = ["Details", "Recipients", "Composition", "Personalization", "Attachments", "Individual review", "Sending & approval"];
const example = "Hello {{HR_NAME}},\n\nI’m writing to express my interest in {{JOB_ROLE}} at {{COMPANY_NAME}}. I’d appreciate the chance to be considered for a suitable opening.\n\nThank you,\n{{CANDIDATE_NAME}}";
const readable = (status: string) => status.replaceAll("_", " ");

export function CampaignList() {
  const [page, setPage] = useState(0);
  const list = useData<Campaign[]>("/campaigns?offset=" + page * 30, true, 8_000);
  return <><Heading title="Campaigns" detail="Review progress and manage outreach campaigns." action={<Link className="button default" href="/workspace/campaigns/create"><Plus size={16} /> New campaign</Link>} />
    <section className="card"><QueryStatus pending={list.isPending} error={list.error} />
      {list.data && (list.data.length ? <Table columns={["Campaign", "Mode", "Status", "Recipients", "Reviewed"]}>{list.data.map((row) => <tr key={row.id}>
        <td><Link href={"/workspace/campaigns/" + row.id}>{row.name}</Link><br /><small>{row.role}</small></td>
        <td>{row.mode === "sandbox" ? "Sandbox" : "Live"}</td><td><span className="chip">{readable(row.status)}</span></td>
        <td>{row.recipient_count}</td><td>{row.reviewed_count}</td></tr>)}</Table> : <Empty>Create your first campaign to preview personalized outreach.</Empty>)}
      <div className="actions"><Button variant="outline" disabled={!page} onClick={() => setPage(page - 1)}>Previous</Button>
        <Button variant="outline" disabled={(list.data?.length ?? 0) < 30} onClick={() => setPage(page + 1)}>Next</Button></div>
    </section></>;
}

export function CreateCampaign() {
  const [step, setStep] = useState(0);
  const [name, setName] = useState("");
  const [role, setRole] = useState("");
  const [details, setDetails] = useState({ category: "Internship application", description: "", industry: "", objective: "" });
  const [batchAi, setBatchAi] = useState(false);
  const [contactIds, setContacts] = useState<string[]>([]);
  const [manual, setManual] = useState("");
  const [filter, setFilter] = useState("");
  const [previous, setPrevious] = useState(true);
  const [subject, setSubject] = useState("Application for {{JOB_ROLE}} at {{COMPANY_NAME}}");
  const [body, setBody] = useState(example);
  const [accountId, setAccount] = useState("");
  const [live, setLive] = useState(false);
  const [documentIds, setDocuments] = useState<string[]>([]);
  const [resumeLink, setResumeLink] = useState("");
  const [interval, setInterval] = useState("");
  const [limit, setLimit] = useState("");
  const [start, setStart] = useState("");
  const [draft, setDraft] = useState<Campaign>();
  const action = useAction();
  const contacts = useData<Contact[]>("/contacts?limit=500");
  const accounts = useData<Accounts>("/accounts");
  const documents = useData<Document[]>("/resumes");
  const templates = useData<Template[]>("/templates");
  const preferences = useData<Settings>("/settings");
  const delay = interval || String(preferences.data?.preferences.interval_seconds ?? 60);
  const daily = limit || String(preferences.data?.preferences.daily_limit ?? 30);
  const addresses = manual.split(/[\s,;]+/).filter(Boolean);
  async function create() {
    const result = await action.run(() => send<Campaign>("/campaigns", {
      name, role, ...details, subject, body, contact_ids: contactIds, emails: addresses, account_id: accountId || null,
      mode: live ? "live" : "sandbox", attachment_ids: documentIds, resume_link: resumeLink || null, exclude_previously_contacted: previous,
      interval_seconds: Number(delay), daily_limit: Number(daily), starts_at: start ? new Date(start).toISOString() : null,
    }));
    if (result) setDraft(result);
  }
  if (draft) return <CampaignDetails id={draft.id} excluded={draft.excluded} promptPersonalization={batchAi} />;
  return <><Heading title="Create Campaign" detail="Build a campaign, then review the actual message for each recipient." />
    <nav className="stepper" aria-label="Campaign steps">{steps.map((label, index) =>
      <span className={index === step ? "current" : ""} key={label}><b>{index + 1}</b>{label}</span>)}</nav>
    <section className="card wizard"><h2>{steps[step]}</h2>
      <form onSubmit={(event) => { event.preventDefault(); if (step === 4) void create(); else setStep(step + 1); }}>
        {step === 0 && <div className="form-grid"><label>Campaign name<input required maxLength={160} value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>Target role<input required maxLength={160} value={role} onChange={(event) => setRole(event.target.value)} /></label>
          <label>Category<select value={details.category} onChange={(event) => setDetails({ ...details, category: event.target.value })}>
            {["Internship application", "Full-time job application", "Referral request", "HR networking", "Recruiter introduction", "Follow-up", "Custom"].map((category) => <option key={category}>{category}</option>)}</select></label>
          <label>Target industry<input maxLength={160} value={details.industry} onChange={(event) => setDetails({ ...details, industry: event.target.value })} /></label>
          <label>Objective<input maxLength={500} value={details.objective} onChange={(event) => setDetails({ ...details, objective: event.target.value })} /></label>
          <label>Description<textarea maxLength={1500} value={details.description} onChange={(event) => setDetails({ ...details, description: event.target.value })} /></label>
        </div>}
        {step === 1 && <><div className="actions"><Link className="button outline" href="/workspace/contacts/import" target="_blank">Import CSV or XLSX</Link><Button variant="ghost" onClick={() => void contacts.refetch()}>Refresh contacts</Button></div>
          <label>Find saved contacts<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Name, company, role, or tag" /></label>
          <QueryStatus pending={contacts.isPending} error={contacts.error} />
          <Checks items={(contacts.data ?? []).filter((item) => [item.name, item.email, item.company, item.role, item.details.tags ?? ""].join(" ").toLowerCase().includes(filter.toLowerCase())).map((item) =>
            ({ id: item.id, label: [item.name || item.email, item.company, item.name ? item.email : ""].filter(Boolean).join(" · ") }))} selected={contactIds} onChange={setContacts} />
          <label>Additional email addresses<textarea value={manual} onChange={(event) => setManual(event.target.value)} placeholder="Paste addresses separated by commas or line breaks" /></label>
          <label className="check"><input type="checkbox" checked={previous} onChange={(event) => setPrevious(event.target.checked)} /> Exclude previously contacted recipients</label>
          <small>{contactIds.length} saved contacts and {addresses.length} manually entered addresses</small></>}
        {step === 2 && <><div className="form-grid"><label>Delivery mode<select value={live ? "live" : "sandbox"} onChange={(event) => setLive(event.target.value === "live")}>
          <option value="sandbox">Sandbox simulation</option><option value="live" disabled={accounts.data?.sandbox !== false}>Live email</option></select></label>
          <label>Sender<select required={live} value={accountId} onChange={(event) => setAccount(event.target.value)}><option value="">Choose mailbox</option>
            {accounts.data?.accounts.map((account) => <option value={account.id} key={account.id}>{account.email}</option>)}</select></label></div>
          {accounts.data?.sandbox && <small>Live delivery is disabled on this deployment.</small>}
          <label>Use a template<select defaultValue="" onChange={(event) => {
            const item = templates.data?.find((row) => row.id === event.target.value);
            setSubject(item?.subject ?? "Application for {{JOB_ROLE}} at {{COMPANY_NAME}}"); setBody(item?.body ?? example);
          }}><option value="">Editable example</option>{templates.data?.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
          <label>Subject<input required maxLength={500} value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
          <label>Message body<textarea required value={body} maxLength={20000} onChange={(event) => setBody(event.target.value)} /></label></>}
        {step === 3 && <><p>MailPilot substitutes contact and candidate fields in each draft. During individual review, use AI to refine the body for that recipient.</p>
          <div className="actions">{["HR_NAME", "COMPANY_NAME", "JOB_ROLE", "CANDIDATE_NAME", "CANDIDATE_EMAIL", "CANDIDATE_PHONE", "RESUME_LINK"].map((key) => <code className="chip" key={key}>{"{{" + key + "}}"}</code>)}</div>
          <small>Fill in your candidate profile before generating personalized drafts.</small>
          <label className="check"><input type="checkbox" checked={batchAi} onChange={(event) => setBatchAi(event.target.checked)} /> Prompt me to personalize all drafts with AI at review</label></>}
        {step === 4 && <><QueryStatus pending={documents.isPending} error={documents.error} />
          <Checks items={(documents.data ?? []).map((item) => ({ id: item.id, label: item.name + " · v" + item.version }))} selected={documentIds} onChange={setDocuments} />
          {preferences.data?.preferences.default_resume && <div><Button variant="outline" onClick={() => setDocuments([preferences.data!.preferences.default_resume])}>Use default resume</Button></div>}
          <label>Resume link for templates<input type="url" value={resumeLink} onChange={(event) => setResumeLink(event.target.value)} placeholder="Paste an optional share link" /></label>
          <div className="form-grid"><label>Interval (seconds)<input required type="number" min={15} max={86400} value={delay} onChange={(event) => setInterval(event.target.value)} /></label>
            <label>Daily attempt limit<input required type="number" min={1} max={100} value={daily} onChange={(event) => setLimit(event.target.value)} /></label>
            <label>Schedule start<input type="datetime-local" value={start} onChange={(event) => setStart(event.target.value)} /></label></div>
          <small>Leave the start time blank to queue after approval. Combined attachments may total up to 5 MB.</small></>}
        <Feedback action={action} /><div className="actions">
          {step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}><ArrowLeft size={16} /> Back</Button>}
          <Button type="submit" disabled={action.busy || (step === 1 && !contactIds.length && !addresses.length)}>
            {step === 4 ? "Generate individual previews" : "Continue"}<ArrowRight size={16} /></Button></div>
      </form>
    </section></>;
}

export function CampaignDetails({ id, excluded, promptPersonalization }: { id: string; excluded?: Campaign["excluded"]; promptPersonalization?: boolean }) {
  const result = useData<Campaign>("/campaigns/" + id, true, 8000);
  const action = useAction();
  const campaign = result.data;
  const [recipientId, setRecipientId] = useState("");
  const [search, setSearch] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [dirty, setDirty] = useState(false);
  const excludedRows = campaign?.excluded ?? excluded ?? [];
  function selectRecipient(next: string) {
    if (dirty && !window.confirm("Discard unsaved changes to this preview?")) return;
    setDirty(false); setConfirming(false); setRecipientId(next);
  }
  const recipients = campaign?.recipients ?? [];
  const visible = recipients.filter((item) => [item.name, item.email, item.company].join(" ").toLowerCase().includes(search.toLowerCase()));
  const active = visible.find((item) => item.id === recipientId) ?? visible[0];
  const index = visible.findIndex((item) => item.id === active?.id);
  const selectedCount = recipients.filter((item) => item.status !== "excluded").length;
  const draft = campaign?.status === "draft";
  async function change(actionName: string) {
    if (actionName === "cancel" && !window.confirm("Cancel remaining recipients in this campaign?")) return;
    await action.run(() => send("/campaigns/" + id + "/" + actionName, {}), "Campaign updated.");
  }
  return <><Heading title={campaign?.name ?? "Campaign Details"} detail={campaign?.role} action={<Link className="button outline" href="/workspace/campaigns">All campaigns</Link>} />
    <QueryStatus pending={result.isPending} error={result.error} />
    {campaign && <>
      <section className="card"><div className="actions"><span className="chip">{readable(campaign.status)}</span>
        <span className="chip">{campaign.mode === "sandbox" ? "Sandbox · simulated delivery" : "Live email"}</span>
        <span>{campaign.reviewed_count} of {selectedCount} included recipients reviewed</span></div>
        <p>{[campaign.details.category, campaign.details.industry, campaign.details.objective].filter(Boolean).join(" · ")}</p>
        {campaign.details.description && <p>{campaign.details.description}</p>}
        <div className="actions">{Object.entries(campaign.counts).map(([state, count]) => <span className="chip" key={state}>{count} {readable(state)}</span>)}</div>
        <div className="actions">{["queued", "scheduled", "sending"].includes(campaign.status) && <Button variant="outline" onClick={() => void change("pause")}>Pause</Button>}
          {campaign.status === "paused" && <Button variant="outline" onClick={() => void change("resume")}>Resume</Button>}
          {["draft", "queued", "scheduled", "sending", "paused"].includes(campaign.status) && <Button variant="ghost" onClick={() => void change("cancel")}>Cancel campaign</Button>}</div>
        <Feedback action={action} />
      </section>
      {draft && <section className="card"><h2>AI personalization</h2>
        <p>{campaign.personalization_pending ? campaign.personalization_pending + " drafts waiting for personalization." :
          promptPersonalization ? "Start the requested AI personalization for your unreviewed drafts." : "Personalize unreviewed drafts using your configured AI provider."}</p>
        <div className="actions"><Button variant="outline" disabled={dirty || action.busy || !!campaign.personalization_pending} onClick={() => void action.run(() =>
          send("/campaigns/" + id + "/personalization/start", {}), "AI personalization queued.")}>Personalize all unreviewed drafts</Button>
          {!!campaign.personalization_pending && <Button variant="ghost" disabled={action.busy} onClick={() => void action.run(() =>
            send("/campaigns/" + id + "/personalization/stop", {}), "Personalization stopped.")}>Stop personalization</Button>}</div>
      </section>}
      {!!excludedRows.length && <section className="card"><h2>Excluded during validation</h2><Table columns={["Address", "Reason"]}>{excludedRows.map((item, i) =>
        <tr key={i}><td>{item.email}</td><td>{item.reason}</td></tr>)}</Table></section>}
      <div className="grid-two"><section className="card"><h2>Recipients</h2><label>Search previews<input value={search} onChange={(event) => { if (!dirty || window.confirm("Discard unsaved changes to this preview?")) { setDirty(false); setSearch(event.target.value); } }} /></label>
        <div className="recipient-list">{visible.map((item) => <button className={"nav-link" + (item.id === active?.id ? " active" : "")} key={item.id} onClick={() => selectRecipient(item.id)}>
          {item.reviewed_at ? <Check size={15} /> : null}<span>{item.email}</span><small>{readable(item.status)}</small></button>)}</div>
        {!visible.length && <Empty>No matching recipients.</Empty>}
      </section>{active && <section className="card">
        <div className="resource-row"><h2>Individual preview</h2><div className="actions">
          <Button variant="outline" aria-label="Previous recipient" disabled={index <= 0} onClick={() => selectRecipient(visible[index - 1].id)}><ArrowLeft size={15} /></Button>
          <Button variant="outline" aria-label="Next recipient" disabled={index >= visible.length - 1} onClick={() => selectRecipient(visible[index + 1].id)}><ArrowRight size={15} /></Button>
        </div></div>
        <p className="muted">To {active.name} &lt;{active.email}&gt;</p>
        <IndividualPreview key={active.id + active.personalization} recipient={active} campaignId={id} editable={draft} onDirty={(value) => { setDirty(value); if (value) setConfirming(false); }} />
      </section>}</div>
      <section className="card"><h2>Sending &amp; approval</h2>
        <p>{campaign.sender ?? "Sandbox sender"} · {campaign.interval_seconds} seconds between attempts · up to {campaign.daily_limit} attempts each UTC day</p>
        <p>{campaign.starts_at ? "Scheduled for " + formatDate(campaign.starts_at) : "Starts after approval"} · {selectedCount} recipients</p>
        {selectedCount > 0 && <small>Minimum planned sending window {Math.ceil(Math.max(selectedCount - 1, 0) * campaign.interval_seconds / 60)} minutes before daily limits or retries.</small>}
        <p>Attachments {campaign.documents.length ? campaign.documents.map((item) => <a className="chip" href={"/api/resumes/" + item.id + "/download"} key={item.id}>{item.name} v{item.version}</a>) : "None"}</p>
        {draft && <><label className="check"><input type="checkbox" checked={confirming} onChange={(event) => setConfirming(event.target.checked)} />
          I approve these {selectedCount} individual messages for {campaign.mode === "sandbox" ? "simulation" : "live delivery"}.</label>
          <div><Button disabled={action.busy || dirty || !!campaign.personalization_pending || !confirming || !selectedCount || campaign.reviewed_count !== selectedCount} onClick={async () => {
            await action.run(() => send("/campaigns/" + id + "/send", { confirm: true, recipient_count: selectedCount }), "Campaign approved and queued.");
            setConfirming(false);
          }}>Confirm {campaign.mode === "sandbox" ? "simulation" : "campaign"}</Button></div></>}
        <Feedback action={action} />
      </section>
      {!draft && <DeliveryLogs id={id} />}
    </>}</>;
}

function IndividualPreview({ recipient, campaignId, editable, onDirty }: { recipient: Recipient; campaignId: string; editable: boolean; onDirty: (value: boolean) => void }) {
  const [subject, setSubject] = useState(recipient.subject);
  const [body, setBody] = useState(recipient.body);
  const action = useAction();
  async function save(reviewed: boolean, excluded: boolean) {
    const result = await action.run(() => send<Recipient>("/campaigns/" + campaignId + "/preview/" + recipient.id, { subject, body, reviewed, excluded }, "PATCH"),
      excluded ? "Recipient excluded." : reviewed ? "Recipient approved." : "Draft saved.");
    if (result) onDirty(false);
  }
  if (["queued", "running"].includes(recipient.personalization)) return <p className="muted">Waiting for AI personalization.</p>;
  if (!editable) return <><strong>{subject}</strong><p className="prewrap">{body}</p>{recipient.error && <p className="feedback error">{recipient.error}</p>}</>;
  return <div className="form-stack">
    <label>Subject<input maxLength={500} value={subject} onChange={(event) => { setSubject(event.target.value); onDirty(true); }} /></label>
    <label>Message<textarea maxLength={20000} value={body} onChange={(event) => { setBody(event.target.value); onDirty(true); }} /></label>
    {recipient.personalization === "failed" && <small className="feedback error">AI personalization did not finish. Edit this draft or retry.</small>}
    {recipient.issues.map((issue) => <small key={issue} className="feedback error">{issue}</small>)}
    <Feedback action={action} />
    <div className="actions"><Button disabled={action.busy} onClick={() => void save(true, false)}>Mark reviewed</Button>
      <Button variant="outline" disabled={action.busy} onClick={() => void save(false, false)}>Save edit</Button>
      <Button variant="outline" disabled={action.busy} onClick={async () => {
        const output = await action.run(() => send<{ output: string }>("/ai", { operation: "personalize", recipient_id: recipient.id,
          prompt: "Refine this message professionally for this recruiter. Keep supplied facts and remove unsupported claims.\n" + body }), "", false);
        if (output) { setBody(output.output); onDirty(true); }
      }}>Personalize with AI</Button>
      {recipient.status !== "excluded" && <Button variant="ghost" disabled={action.busy} onClick={() => void save(false, true)}>Exclude</Button>}</div>
  </div>;
}

function DeliveryLogs({ id }: { id: string }) {
  const logs = useData<{ id: string; attempt: number; outcome: string; detail: string; created_at: string }[]>("/campaigns/" + id + "/logs", true, 8000);
  return <section className="card"><h2>Execution log</h2><QueryStatus pending={logs.isPending} error={logs.error} />
    {logs.data && (logs.data.length ? <Table columns={["Time", "Attempt", "Outcome", "Detail"]}>{logs.data.map((log) => <tr key={log.id}>
      <td>{formatDate(log.created_at)}</td><td>{log.attempt}</td><td>{readable(log.outcome)}</td><td>{log.detail}</td></tr>)}</Table> : <Empty>No attempts recorded yet.</Empty>)}</section>;
}
