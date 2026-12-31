"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowUp, FileText, History, Mail, Plus, Sparkles } from "lucide-react";
import { formatDate, send } from "@/lib/api";
import { useAction, useData, type Settings } from "@/lib/data";
import { Feedback } from "./forms";
import { Button } from "./ui/button";
import { Heading, QueryStatus } from "./states";
import styles from "./assistant.module.css";

type Generation = { id: string; provider: string; operation: string; created_at: string; output: string };
type Turn = { prompt: string; generation: Generation };

const providers = {
  groq: "Groq",
  gemini: "Google Gemini",
  openai: "OpenAI",
  openclaw: "OpenClaw (local gateway)",
};

const suggestions = [
  { label: "Draft a follow-up", operation: "generate", prompt: "Draft a short, professional follow-up after an interview." },
  { label: "Improve an email", operation: "rewrite", prompt: "Rewrite this email to be clearer and more concise:\n\n" },
  { label: "Summarize a conversation", operation: "summarize", prompt: "Summarize this conversation and list any next steps:\n\n" },
];

export function AssistantPage() {
  const history = useData<Generation[]>("/ai");
  const settings = useData<Settings>("/settings");
  const action = useAction();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState("");
  const [prompt, setPrompt] = useState("");
  const [operation, setOperation] = useState("assist");
  const [providerChoice, setProviderChoice] = useState("");
  const [includeWorkspace, setIncludeWorkspace] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const readyProviders = Object.entries(providers).filter(([id]) => settings.data?.providers[id]);
  const defaultProvider = settings.data?.preferences.ai_provider ?? "";
  const provider = providerChoice || (settings.data?.providers[defaultProvider] ? defaultProvider : "");
  const ready = Boolean(provider && settings.data?.providers[provider]);
  const openClawSelected = provider === "openclaw";
  const chatStarted = turns.length > 0 || Boolean(pending);

  useEffect(() => {
    const panel = transcript.current;
    if (panel) panel.scrollTop = panel.scrollHeight;
  }, [turns.length, pending]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !prompt.trim() || submitting.current) return;
    submitting.current = true;
    const request = prompt.trim();
    setPrompt("");
    setPending(request);
    setEditing(null);
    const result = await action.run(() => send<Generation>("/ai", {
      prompt: request,
      operation,
      provider,
      use_workspace: !openClawSelected && includeWorkspace,
      turns: turns.filter(({ generation }) => generation.output.trim()).slice(-6).map(({ prompt: previous, generation }) => ({
        prompt: previous.slice(0, 4000),
        reply: generation.output.slice(0, 4000),
      })),
    }));
    if (result) {
      setProviderChoice(result.provider);
      setTurns((previous) => [...previous, { prompt: request, generation: result }]);
    } else {
      setPrompt(request);
    }
    setPending("");
    submitting.current = false;
  }

  function newChat() {
    setTurns([]);
    setPrompt("");
    setOperation("assist");
    setIncludeWorkspace(false);
    setEditing(null);
    setCopyStatus("");
    composer.current?.focus();
  }

  async function copy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopyStatus("Response copied.");
    } catch {
      setCopyStatus("Copy failed. Select the response to copy it.");
    }
  }

  return <>
    <Heading title="AI Assistant" detail="Draft email, refine a reply, or summarize a conversation." />
    <div className={styles.layout}>
      <section className={styles.chat} aria-label="MailPilot chat">
        <header className={styles.header}>
          <span className={styles.identity}><span className="icon-box"><Sparkles size={18} aria-hidden="true" /></span><strong>MailPilot</strong></span>
          <Button variant="outline" disabled={action.busy || (!chatStarted && !prompt)} onClick={newChat}><Plus size={16} aria-hidden="true" /> New chat</Button>
        </header>
        <div className={styles.transcript} ref={transcript} role="log" aria-label="Conversation">
          {!chatStarted && <div className={styles.welcome}>
            <span className="icon-box"><Mail size={18} aria-hidden="true" /></span>
            <h2>What are you working on?</h2>
            <div className={styles.suggestions}>{suggestions.map((suggestion) =>
              <Button key={suggestion.label} variant="outline" onClick={() => {
                setOperation(suggestion.operation);
                setPrompt(suggestion.prompt);
                composer.current?.focus();
              }}>{suggestion.label}</Button>
            )}</div>
          </div>}
          {turns.map(({ prompt: request, generation }) => <div key={generation.id} className={styles.turn}>
            <div className={styles.userMessage}><span>You</span><p>{request}</p></div>
            <div className={styles.reply}>
              <span className={styles.replyLabel}><Sparkles size={15} aria-hidden="true" /> MailPilot</span>
              {editing === generation.id ? <textarea aria-label="Edit response" autoFocus value={generation.output} onChange={(event) => {
                const output = event.target.value;
                setTurns((previous) => previous.map((turn) => turn.generation.id === generation.id
                  ? { ...turn, generation: { ...turn.generation, output } }
                  : turn));
              }} /> : <p>{generation.output}</p>}
              <div className={styles.replyActions}>
                <Button variant="ghost" disabled={action.busy} onClick={() => setEditing(editing === generation.id ? null : generation.id)}>
                  {editing === generation.id ? "Done editing" : "Edit response"}
                </Button>
                <Button variant="ghost" onClick={() => void copy(generation.output)}>Copy</Button>
              </div>
            </div>
          </div>)}
          {pending && <div className={styles.turn}>
            <div className={styles.userMessage}><span>You</span><p>{pending}</p></div>
            <p className={styles.replyLabel}><Sparkles size={15} aria-hidden="true" /> MailPilot is drafting…</p>
          </div>}
        </div>
        <form className={styles.composer} onSubmit={submit}>
          <div className={styles.controls}>
            <label>Action<select value={operation} disabled={action.busy} onChange={(event) => setOperation(event.target.value)}>
              <option value="assist">Ask a question</option><option value="generate">Draft email</option>
              <option value="rewrite">Rewrite</option><option value="summarize">Summarize</option><option value="classify">Classify</option>
            </select></label>
            {readyProviders.length > 0 && <label>Provider<select required disabled={chatStarted} value={ready ? provider : ""} onChange={(event) => setProviderChoice(event.target.value)}>
              <option value="" disabled>Choose a provider</option>
              {readyProviders.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
            </select></label>}
          </div>
          <div className={styles.input}>
            <textarea aria-label="Message MailPilot" placeholder={chatStarted ? "Ask a follow-up…" : "Message MailPilot…"}
              ref={composer} maxLength={15000} value={prompt} readOnly={action.busy}
              onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }} />
            <Button type="submit" disabled={action.busy || !ready || !prompt.trim()} aria-label="Send message"><ArrowUp size={19} aria-hidden="true" /></Button>
          </div>
          {openClawSelected ? <small>OpenClaw receives messages from this chat. Leave out synced email and other private data.</small> :
            <label className="check"><input type="checkbox" checked={includeWorkspace} disabled={chatStarted} onChange={(event) => setIncludeWorkspace(event.target.checked)} />
              Include recent mailbox and application data</label>}
          <QueryStatus pending={settings.isPending} error={settings.error} retry={() => void settings.refetch()} />
          {settings.data && readyProviders.length === 0 && <p className="muted">Ask the server operator to configure a provider. <Link href="/workspace/settings/ai">AI Configuration</Link></p>}
          {prompt && <Feedback action={action} />}
          <span role="status" className={styles.status}>{copyStatus}</span>
        </form>
      </section>
      <details className={styles.history}>
        <summary><History size={16} aria-hidden="true" /> Generation history</summary>
        <div className={styles.historyList}>
          <QueryStatus pending={history.isPending} error={history.error} retry={() => void history.refetch()} />
          {history.data?.length === 0 && <small>No saved responses yet.</small>}
          {history.data?.map((item) => <details key={item.id}>
            <summary><FileText size={15} aria-hidden="true" /><span>{item.operation} · {item.provider}<small>{formatDate(item.created_at)}</small></span></summary>
            <p>{item.output}</p>
          </details>)}
        </div>
      </details>
    </div>
  </>;
}
