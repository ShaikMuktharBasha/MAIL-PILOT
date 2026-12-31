"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowRight, Inbox, Link2, Shield, Sparkles } from "lucide-react";
import { api, formatDate, send, type User } from "@/lib/api";
import { useAction, useData, type Accounts, type Settings } from "@/lib/data";
import { Feedback, Fields, Table } from "./forms";
import { Button } from "./ui/button";
import { Empty, Heading, QueryStatus } from "./states";

const aiProviders = {
  groq: "Groq",
  gemini: "Google Gemini",
  openai: "OpenAI",
  openclaw: "OpenClaw (local gateway)",
};

export function ConnectedAccounts() {
  const result = useData<Accounts>("/accounts");
  const action = useAction();
  const [syncing, setSyncing] = useState<string | null>(null);
  return <><Heading title="Connected Accounts" detail="Connect Gmail or Outlook to sync messages and choose a verified sender." />
    <QueryStatus pending={result.isPending} error={result.error} />
    {result.data && <><div className="grid-two">{(["gmail", "outlook"] as const).map((provider) => <section className="card" key={provider}>
      <span className="icon-box"><Inbox size={18} /></span><h2>{provider === "gmail" ? "Gmail" : "Microsoft Outlook"}</h2>
      {result.data.configured[provider] ? <div><a className="button default" href={"/api/accounts/oauth/" + provider}><Link2 size={16} /> Connect</a></div> :
        <p className="muted">This provider needs OAuth credentials on the server.</p>}
    </section>)}</div>
    <section className="card"><h2>Mailboxes</h2>{result.data.sandbox && <p className="chip">Sandbox enabled · live delivery disabled</p>}
      {result.data.accounts.length ? <Table columns={["Email", "Provider", "Actions"]}>{result.data.accounts.map((row) => <tr key={row.id}>
        <td>{row.email}</td><td>{row.provider}</td><td><div className="actions">
          <Button variant="outline" disabled={action.busy} onClick={async () => {
            setSyncing(row.id);
            try {
              await action.run(() => send<{ imported: number; replies: number }>("/accounts/" + row.id + "/sync", {}),
                ({ imported }) => imported === 0 ? "Sync complete. No new messages in this batch."
                  : `Sync complete. Imported ${imported} ${imported === 1 ? "message" : "messages"}.`);
            } finally {
              setSyncing(null);
            }
          }}>{syncing === row.id ? "Syncing…" : "Sync"}</Button>
          <Button variant="ghost" disabled={action.busy} onClick={() => {
            if (window.confirm("Disconnect " + row.email + "?")) void action.run(() => api("/accounts/" + row.id, { method: "DELETE" }), "Mailbox disconnected.");
          }}>Disconnect</Button></div></td></tr>)}</Table> : <Empty>No connected accounts.</Empty>}
      <Feedback action={action} />
    </section></>}
  </>;
}

export function PreferencePage({ kind }: { kind: "ai" | "sending" }) {
  const result = useData<Settings>("/settings");
  const suppression = useData<{ id: string; email: string; reason: string }[]>("/settings/suppression", kind === "sending");
  const action = useAction();
  const ai = kind === "ai";
  return <><Heading title={ai ? "AI Configuration" : "Sending Preferences"} detail={ai ? "Choose the provider for generation and personalization." : "Set campaign defaults and manage opted-out recipients."} />
    <QueryStatus pending={result.isPending} error={result.error} />
    {result.data && <section className="card wizard"><form onSubmit={(event) => {
      event.preventDefault();
      const values = new FormData(event.currentTarget);
      const preferences = result.data!.preferences;
      void action.run(() => send("/settings", ai ? { ...preferences, ai_provider: values.get("provider") } :
        { ...preferences, interval_seconds: Number(values.get("interval")), daily_limit: Number(values.get("limit")), notifications: values.has("notifications"), followup_days: String(values.get("followups") ?? "").split(",").map((day) => day.trim()).filter(Boolean).map(Number) }, "PUT"), "Preferences saved.");
    }}>
      {ai ? <><label>AI provider<select name="provider" defaultValue={result.data.preferences.ai_provider}><option value="groq">Groq</option><option value="gemini">Google Gemini</option><option value="openai">OpenAI</option></select></label>
        <div className="actions">{Object.entries(result.data.providers).filter(([provider]) => provider !== "openclaw").map(([provider, ready]) => <span className="chip" key={provider}>{provider} · {ready ? "Configured" : "Unavailable"}</span>)}</div></> :
        <><div className="form-grid">
          <label>Default interval (seconds)<input type="number" name="interval" min={15} max={86400} required defaultValue={result.data.preferences.interval_seconds} /></label>
          <label>Default daily limit<input type="number" name="limit" min={1} max={100} required defaultValue={result.data.preferences.daily_limit} /></label>
        </div><label>Follow-up day offsets<input name="followups" defaultValue={result.data.preferences.followup_days.join(", ")} placeholder="5, 12, 20" /><small>Separate days with commas. Leave blank to turn off automatic follow-up drafts.</small></label><label className="check"><input name="notifications" type="checkbox" defaultChecked={result.data.preferences.notifications} /> Show notifications in the workspace menu</label></>}
      <div><Button type="submit" disabled={action.busy}>Save preferences</Button></div>
    </form><Feedback action={action} /></section>}
    {!ai && <section className="card"><h2>Suppression list</h2>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const form = event.currentTarget;
        const output = await action.run(() => send("/settings/suppression", Object.fromEntries(new FormData(form))), "Added to suppression list.");
        if (output) form.reset();
      }}><Fields fields={[{ key: "email", label: "Email", type: "email", required: true }, { key: "reason", label: "Reason" }]} values={{ reason: "Opt-out" }} />
        <div><Button type="submit" disabled={action.busy}>Suppress recipient</Button></div></form>
      <QueryStatus pending={suppression.isPending} error={suppression.error} />
      {suppression.data && (suppression.data.length ? <Table columns={["Email", "Reason", ""]}>{suppression.data.map((row) => <tr key={row.id}>
        <td>{row.email}</td><td>{row.reason}</td><td><Button variant="ghost" disabled={action.busy} onClick={() => {
          if (window.confirm("Remove " + row.email + " from suppression?")) void action.run(() => api("/settings/suppression/" + row.id, { method: "DELETE" }), "Removed from suppression.");
        }}>Remove</Button></td></tr>)}</Table> : <Empty>No opted-out addresses are registered.</Empty>)}
    </section>}
  </>;
}

export function ProfilePage({ embedded, onSaved }: { embedded?: boolean; onSaved?: () => void }) {
  const result = useData<User>("/users/me");
  const action = useAction();
  return <>{!embedded && <Heading title="Profile Settings" detail="Candidate details are available when rendering templates or drafting with AI." />}
    <QueryStatus pending={result.isPending} error={result.error} />
    {result.data && <section className="card wizard"><p>{result.data.email}</p><form onSubmit={async (event) => {
      event.preventDefault();
      const output = await action.run(() => send<User>("/users/me", { ...Object.fromEntries(new FormData(event.currentTarget)),
        onboarded: !embedded || result.data?.profile.onboarded === true }, "PUT"), "Profile updated.");
      if (output) onSaved?.();
    }}><Fields fields={[{ key: "name", label: "Full name", required: true }, { key: "title", label: "Target role" }, { key: "phone", label: "Phone", type: "tel" },
      { key: "skills", label: "Skills and experience you want to use in outreach", type: "textarea" }]} values={{ name: result.data.name, ...result.data.profile, onboarded: undefined }} />
      <div><Button type="submit" disabled={action.busy}>Save candidate profile</Button></div></form><Feedback action={action} /></section>}
  </>;
}

export function SecurityPage() {
  const result = useData<{ sessions: number; events: { id: string; action: string; created_at: string }[] }>("/users/security");
  const action = useAction();
  return <><Heading title="Security" detail="Review sessions and recent account activity." />
    <QueryStatus pending={result.isPending} error={result.error} />
    {result.data && <><section className="card"><h2>Active sessions</h2><p>{result.data.sessions} active sessions</p>
      <div className="actions"><Button variant="outline" disabled={action.busy} onClick={() => {
        if (window.confirm("Sign out of all other MailPilot sessions?")) void action.run(() => send("/users/security/revoke", {}), "Other sessions revoked.");
      }}><Shield size={16} /> Revoke other sessions</Button><Link className="button ghost" href="/forgot-password">Reset password</Link></div><Feedback action={action} /></section>
      <section className="card"><h2>Recent account activity</h2>{result.data.events.length ? <Table columns={["Action", "Time"]}>{result.data.events.map((event) =>
        <tr key={event.id}><td>{event.action}</td><td>{formatDate(event.created_at)}</td></tr>)}</Table> : <Empty>No security activity.</Empty>}</section></>}
  </>;
}

export function Onboarding() {
  const values = useData<User>("/users/me");
  const [step, setStep] = useState(0);
  const action = useAction();
  const router = useRouter();
  const steps = ["Welcome", "Connect a mailbox", "Configure AI", "Candidate profile", "Upload a resume", "Sending preferences", "Finish"];
  const links = ["", "settings/accounts", "settings/ai", "", "resumes", "settings/sending"];
  function finish(path: string) {
    if (values.data) {
      const { name, profile } = values.data;
      void action.run(async () => {
        await send("/users/me", { name, ...profile, onboarded: true }, "PUT");
        router.replace(path);
      });
    }
  }
  return <><Heading title="Get Started" detail="Choose what you want to use MailPilot for today." />
    {step === 0 && <section className="card section-choice">
      <span className="icon-box"><Inbox size={18} aria-hidden="true" /></span>
      <h2>Everyday email</h2>
      <p>Connect your mailbox, read and reply to messages, and schedule individual emails.</p>
      <Button variant="outline" disabled={action.busy || !values.data} onClick={() => finish("/workspace/email")}>Open everyday email <ArrowRight size={15} aria-hidden="true" /></Button>
      <QueryStatus pending={values.isPending} error={values.error} retry={() => void values.refetch()} />
    </section>}
    <section className="card wizard"><small>Step {step + 1} of {steps.length}</small><h2>{steps[step]}</h2>
      {step === 0 && <p>For recruiter outreach, connect your email, prepare your candidate profile, and set up your first campaign.</p>}
      {links[step] && <p><Link className="button outline" href={"/workspace/" + links[step]} target="_blank">Open {steps[step].toLowerCase()} <ArrowRight size={15} /></Link></p>}
      {step === 6 && <p>Your workspace is ready. You can update the setup from Settings at any time.</p>}
      <Feedback action={action} />
      <div className="actions">{step > 0 && <Button variant="outline" onClick={() => setStep(step - 1)}>Back</Button>}
        {step < steps.length - 1 ? <Button disabled={action.busy} onClick={() => setStep(step + 1)}>{step ? "Continue or skip" : "Set up recruiter outreach"}</Button> :
          <Button disabled={action.busy || !values.data} onClick={() => finish("/workspace")}>Open dashboard</Button>}</div>
    </section>{step === 3 && <ProfilePage embedded onSaved={() => setStep(4)} />}
  </>;
}

type Generation = { id: string; provider: string; operation: string; created_at: string; output: string };

export function AssistantPage() {
  const history = useData<Generation[]>("/ai");
  const settings = useData<Settings>("/settings");
  const action = useAction();
  const [prompt, setPrompt] = useState("");
  const [output, setOutput] = useState("");
  const [providerChoice, setProviderChoice] = useState("");
  const readyProviders = Object.entries(aiProviders).filter(([id]) => settings.data?.providers[id]);
  const defaultProvider = settings.data?.preferences.ai_provider ?? "";
  const provider = providerChoice || (settings.data?.providers[defaultProvider] ? defaultProvider : "");
  const ready = Boolean(provider && settings.data?.providers[provider]);
  const openClawSelected = provider === "openclaw";
  return <><Heading title="AI Assistant" detail="Draft emails, summarize conversations, and review application activity." />
    <div className="grid-two"><section className="card"><h2>Ask MailPilot</h2>
      <form onSubmit={async (event) => {
        event.preventDefault();
        if (!ready) return;
        const data = new FormData(event.currentTarget);
        const result = await action.run(() => send<Generation>("/ai", {
          prompt,
          operation: data.get("operation"),
          provider,
          use_workspace: !openClawSelected && data.has("workspace"),
        }));
        if (result) setOutput(result.output);
      }}><label>Request<textarea required maxLength={15000} value={prompt} onChange={(event) => setPrompt(event.target.value)} placeholder="Write a professional follow-up for a software internship." /></label>
        <label>Action<select name="operation"><option value="assist">Ask a question</option><option value="generate">Draft email</option>
          <option value="rewrite">Rewrite</option><option value="summarize">Summarize</option><option value="classify">Classify</option></select></label>
        {readyProviders.length > 0 && <label>Provider<select required value={ready ? provider : ""} onChange={(event) => setProviderChoice(event.target.value)}>
          <option value="" disabled>Choose a configured provider</option>
          {readyProviders.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select></label>}
        {openClawSelected
          ? <p className="muted">OpenClaw receives only what you type here. Leave out synced email and other private data.</p>
          : <label className="check"><input name="workspace" type="checkbox" /> Include recent mailbox and application data with the request</label>}
        <div><Button type="submit" disabled={action.busy || !ready}><Sparkles size={16} /> {action.busy ? "Generating…" : "Generate"}</Button></div>
      </form><Feedback action={action} />
      <QueryStatus pending={settings.isPending} error={settings.error} retry={() => void settings.refetch()} />
      {settings.data && readyProviders.length === 0 &&
        <p className="muted">AI generation needs a provider configured by the server operator. View <Link href="/workspace/settings/ai">AI Configuration</Link>.</p>}
      {output && <label>Editable result<textarea value={output} onChange={(event) => setOutput(event.target.value)} /></label>}
    </section><section className="card"><h2>Generation history</h2><QueryStatus pending={history.isPending} error={history.error} />
      {history.data && (history.data.length ? history.data.map((item) => <details key={item.id}><summary>{item.operation} · {item.provider} · {formatDate(item.created_at)}</summary><p className="prewrap">{item.output}</p></details>) : <Empty>No AI generations yet.</Empty>)}
    </section></div>
  </>;
}

export function NotificationsPage() {
  const result = useData<{ id: string; title: string; body: string; read: boolean; created_at: string }[]>("/notifications");
  const action = useAction();
  return <><Heading title="Notifications" detail="Review replies, campaign outcomes, and scheduled mail activity." />
    <section className="card"><QueryStatus pending={result.isPending} error={result.error} /><Feedback action={action} />
      {result.data && (result.data.length ? result.data.map((item) => <div className="resource-row" key={item.id}><div>
        <strong>{item.title}</strong> {!item.read && <span className="chip">Unread</span>}<p>{item.body}</p><small>{formatDate(item.created_at)}</small></div>
        {!item.read && <Button variant="outline" disabled={action.busy} onClick={() => void action.run(() => send("/notifications/" + item.id + "/read", {}))}>Mark read</Button>}</div>) : <Empty>You’re caught up.</Empty>)}
    </section></>;
}
