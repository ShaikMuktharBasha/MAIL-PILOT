"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUp, Ellipsis, FileText, History, Mail, Maximize2, MessageSquare, Minus, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";
import { api, formatDate, send } from "@/lib/api";
import { useAction, useData, type Settings } from "@/lib/data";
import { Feedback } from "./forms";
import { Button } from "./ui/button";
import { Heading, QueryStatus } from "./states";
import styles from "./assistant.module.css";

type Generation = { id: string; provider: string; operation: string; created_at: string; output: string };
type ChatSummary = { id: string; title: string; provider: string; use_workspace: boolean; revision: number; updated_at: string };
type ChatTurn = { id: string; prompt: string; reply: string; operation: string };
type Chat = ChatSummary & { turns: ChatTurn[] };
type ChatPage = { chats: ChatSummary[]; next_offset: number | null };
type ChatManagement = { chat: ChatSummary; action: "rename" | "delete" };
export const assistantPath = "/workspace/assistant";
const chatsKey = ["assistant-chats"];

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
  const params = useSearchParams();
  const chatId = params.get("chat");
  return <>
    <Heading title="AI Assistant" detail="Draft email, refine a reply, or summarize a conversation." />
    {params.get("view") === "full" && <AssistantWorkspace chatId={chatId} onSelectChat={(id, replace) => {
      const url = assistantPath + "?view=full" + (id ? "&chat=" + encodeURIComponent(id) : "");
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }} />}
  </>;
}

export function AssistantBubble({ open, onOpenChange, userId }: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userId: string;
}) {
  const path = usePathname();
  const params = useSearchParams();
  const dedicated = path === assistantPath;
  const routeChat = dedicated ? params.get("chat") : null;
  const [activeChat, setActiveChat] = useState<string | null>(null);
  const [used, setUsed] = useState(false);
  const floating = useRef<HTMLDivElement>(null);
  const launcher = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const selectionKey = "mailpilot-assistant-chat:" + userId;
  const chatId = routeChat ?? activeChat;

  useEffect(() => {
    try { setActiveChat(window.sessionStorage.getItem(selectionKey)); }
    catch { setActiveChat(null); }
  }, [selectionKey]);

  useEffect(() => {
    if (open) {
      setUsed(true);
      heading.current?.focus();
    } else if (used) {
      launcher.current?.focus();
    }
  }, [open, used]);

  useEffect(() => {
    const bubble = floating.current;
    const viewport = window.visualViewport;
    if (!open || !bubble || !viewport) return;

    const fitVisibleViewport = () => {
      const bottom = Math.max(0, document.documentElement.clientHeight - viewport.offsetTop - viewport.height);
      bubble.style.setProperty("--assistant-visible-height", `${viewport.height}px`);
      bubble.style.setProperty("--assistant-bottom-offset", `${bottom}px`);
      bubble.toggleAttribute("data-short-viewport", viewport.height < 420);
    };

    fitVisibleViewport();
    viewport.addEventListener("resize", fitVisibleViewport);
    viewport.addEventListener("scroll", fitVisibleViewport);
    window.addEventListener("resize", fitVisibleViewport);
    return () => {
      viewport.removeEventListener("resize", fitVisibleViewport);
      viewport.removeEventListener("scroll", fitVisibleViewport);
      window.removeEventListener("resize", fitVisibleViewport);
      bubble.style.removeProperty("--assistant-visible-height");
      bubble.style.removeProperty("--assistant-bottom-offset");
      bubble.removeAttribute("data-short-viewport");
    };
  }, [open]);

  if (dedicated && params.get("view") === "full") return null;

  function close() {
    onOpenChange(false);
  }

  function selectChat(id: string | null, replace?: boolean) {
    setActiveChat(id);
    try {
      if (id) window.sessionStorage.setItem(selectionKey, id);
      else window.sessionStorage.removeItem(selectionKey);
    } catch {
      // The selected chat is still available while the widget is mounted.
    }
    if (dedicated && window.location.pathname === assistantPath) {
      const url = assistantPath + (id ? "?chat=" + encodeURIComponent(id) : "");
      if (replace) window.history.replaceState(null, "", url);
      else window.history.pushState(null, "", url);
    }
  }

  return <div className={styles.floating} ref={floating}>
    {(open || used) && <section id="mailpilot-assistant-popup" className={styles.popup} hidden={!open}
      role="dialog" aria-labelledby="assistant-popup-title" onKeyDown={(event) => {
        if (event.key === "Escape" && !event.defaultPrevented && !(event.target as HTMLElement).closest("dialog[open]")) {
          event.stopPropagation();
          close();
        }
      }}>
      <header className={styles.popupHeader}>
        <h2 id="assistant-popup-title" tabIndex={-1} ref={heading}><Sparkles size={18} aria-hidden="true" /> AI Assistant</h2>
        <div className={styles.popupActions}>
          <Link href={assistantPath + "?view=full" + (chatId ? "&chat=" + encodeURIComponent(chatId) : "")}
            className={styles.windowButton} aria-label="Expand assistant" title="Expand assistant" onClick={() => onOpenChange(false)}>
            <Maximize2 size={16} aria-hidden="true" />
          </Link>
          <button type="button" className={styles.windowButton} aria-label="Minimize assistant" title="Minimize assistant" onClick={close}>
            <Minus size={19} aria-hidden="true" />
          </button>
        </div>
      </header>
      <AssistantWorkspace compact chatId={chatId} onSelectChat={selectChat} />
    </section>}
    <button type="button" ref={launcher} className={styles.launcher} aria-expanded={open} aria-haspopup="dialog"
      aria-controls={open || used ? "mailpilot-assistant-popup" : undefined}
      aria-label={open ? "Minimize AI Assistant" : "Open AI Assistant"}
      title={open ? "Minimize AI Assistant" : "Open AI Assistant"} onClick={open ? close : () => onOpenChange(true)}>
      {open ? <X size={23} aria-hidden="true" /> : <MessageSquare size={25} aria-hidden="true" />}
    </button>
  </div>;
}

function AssistantWorkspace({ chatId, onSelectChat, compact = false }: {
  chatId: string | null;
  onSelectChat: (id: string | null, replace?: boolean) => void;
  compact?: boolean;
}) {
  const cache = useQueryClient();
  const [waiting, setWaiting] = useState(false);
  const [draftVersion, setDraftVersion] = useState(0);
  const [openOptions, setOpenOptions] = useState<string | null>(null);
  const [management, setManagement] = useState<ChatManagement | null>(null);
  const [showHistory, setShowHistory] = useState(false);
  const chats = useInfiniteQuery({
    queryKey: chatsKey,
    queryFn: ({ pageParam }) => api<ChatPage>("/ai/chats?offset=" + pageParam),
    initialPageParam: 0,
    getNextPageParam: (page) => page.next_offset ?? undefined,
  });
  const saved = chats.data?.pages.flatMap((page) => page.chats) ?? [];

  function switchChat(id?: string) {
    if (waiting) return;
    setOpenOptions(null);
    setShowHistory(false);
    if (!id) setDraftVersion((version) => version + 1);
    onSelectChat(id ?? null);
  }

  function chatChanged(id: string, renamed?: ChatSummary) {
    const detailKey = ["/ai/chats/" + id];
    if (renamed) {
      cache.setQueryData<Chat>(detailKey, (current) => current && { ...current, title: renamed.title });
      void cache.invalidateQueries({ queryKey: detailKey });
    } else {
      if (chatId === id) onSelectChat(null, true);
      cache.removeQueries({ queryKey: detailKey, exact: true });
      void cache.invalidateQueries({ queryKey: ["/ai"] });
    }
    void cache.invalidateQueries({ queryKey: chatsKey });
    setManagement(null);
  }

  return <>
    <div className={compact ? styles.compact : styles.layout}>
      {compact && <div className={styles.compactToolbar}>
        <Button variant="ghost" aria-expanded={showHistory} aria-controls="assistant-popup-history"
          onClick={() => setShowHistory(!showHistory)}><History size={16} aria-hidden="true" /> Chat history</Button>
        <Button variant="ghost" disabled={waiting} onClick={() => switchChat()}>
          <Plus size={16} aria-hidden="true" /> New chat
        </Button>
      </div>}
      <aside className={styles.sidebar} aria-label="Chat history" id={compact ? "assistant-popup-history" : undefined}
        hidden={compact && !showHistory}>
        {!compact && <header className={styles.sidebarHeader}>
          <h2><History size={16} aria-hidden="true" /> Chat history</h2>
          <Button variant="outline" disabled={waiting} onClick={() => switchChat()}>
            <Plus size={16} aria-hidden="true" /> New chat
          </Button>
        </header>}
        <nav className={styles.chatList} aria-label="Saved conversations">
          <QueryStatus pending={chats.isPending} error={chats.error} retry={() => void chats.refetch()} />
          {chats.isSuccess && !saved.length && <small>Send a message to save your first chat.</small>}
          {saved.map((chat) => <div className={styles.chatRow} key={chat.id}>
            <button className={styles.chatLink} type="button" aria-current={chatId === chat.id ? "page" : undefined}
              disabled={waiting} onClick={() => switchChat(chat.id)}>
              <MessageSquare size={15} aria-hidden="true" />
              <span><strong>{chat.title}</strong><small>{formatDate(chat.updated_at)}</small></span>
            </button>
            <Button variant="ghost" className={styles.chatOptions} aria-label={"Options for " + chat.title}
              aria-expanded={openOptions === chat.id} disabled={waiting}
              onClick={() => setOpenOptions(openOptions === chat.id ? null : chat.id)}>
              <Ellipsis size={18} aria-hidden="true" />
            </Button>
            {openOptions === chat.id && <div className={styles.chatActions}>
              <Button variant="ghost" disabled={waiting} onClick={() => { setOpenOptions(null); setManagement({ chat, action: "rename" }); }}>
                <Pencil size={14} aria-hidden="true" /> Rename
              </Button>
              <Button variant="ghost" disabled={waiting} onClick={() => { setOpenOptions(null); setManagement({ chat, action: "delete" }); }}>
                <Trash2 size={14} aria-hidden="true" /> Delete
              </Button>
            </div>}
          </div>)}
          {chats.hasNextPage && <Button variant="ghost" disabled={chats.isFetchingNextPage} onClick={() => void chats.fetchNextPage()}>Load older chats</Button>}
        </nav>
      </aside>
      <ChatPanel key={chatId ?? "new-" + draftVersion} chatId={chatId} onWaiting={setWaiting} compact={compact}
        onCreated={(id) => onSelectChat(id, true)} />
    </div>
    {management && <ChatManagementDialog management={management} onClose={() => setManagement(null)}
      onChanged={(renamed) => chatChanged(management.chat.id, renamed)} />}
  </>;
}

function ChatManagementDialog({ management, onClose, onChanged }: {
  management: ChatManagement;
  onClose: () => void;
  onChanged: (renamed?: ChatSummary) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [title, setTitle] = useState(management.chat.title);
  const action = useAction();
  const renaming = management.action === "rename";
  const heading = renaming ? "Rename chat" : "Delete chat";

  useEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (action.busy || (renaming && !title.trim())) return;
    const path = "/ai/chats/" + management.chat.id;
    const result = await action.run(async () => {
      if (renaming) return { renamed: await send<ChatSummary>(path, { title: title.trim() }, "PATCH") };
      await api(path, { method: "DELETE" });
      return {};
    }, "", false);
    if (result) onChanged(result.renamed);
  }

  return <dialog className={styles.managementDialog} ref={dialog} aria-label={heading} onClose={onClose}
    onCancel={(event) => { if (action.busy) event.preventDefault(); }}>
    <form onSubmit={(event) => void submit(event)}>
      <h2>{heading}</h2>
      {renaming ? <label>Chat name<input autoFocus required maxLength={100} value={title}
        onChange={(event) => setTitle(event.target.value)} /></label>
        : <p>Delete <strong>{management.chat.title}</strong> and all its messages? This cannot be undone.</p>}
      <Feedback action={action} />
      <div className={styles.dialogActions}>
        <Button variant="outline" autoFocus={!renaming} disabled={action.busy} onClick={() => dialog.current?.close()}>Cancel</Button>
        <Button type="submit" className={renaming ? undefined : styles.deleteButton}
          disabled={action.busy || (renaming && !title.trim())}>{renaming ? "Save name" : "Delete chat"}</Button>
      </div>
    </form>
  </dialog>;
}

function ChatPanel({ chatId, onWaiting, onCreated, compact }: {
  chatId: string | null;
  onWaiting: (waiting: boolean) => void;
  onCreated: (id: string) => void;
  compact: boolean;
}) {
  const history = useData<Generation[]>("/ai", !compact);
  const settings = useData<Settings>("/settings");
  const cache = useQueryClient();
  const current = useData<Chat>("/ai/chats/" + chatId, Boolean(chatId));
  const action = useAction();
  const [pending, setPending] = useState("");
  const [prompt, setPrompt] = useState("");
  const [chosenOperation, setOperation] = useState("");
  const [providerChoice, setProviderChoice] = useState("");
  const [workspaceChoice, setIncludeWorkspace] = useState(false);
  const [editing, setEditing] = useState<{ id: string; reply: string } | null>(null);
  const [copyStatus, setCopyStatus] = useState("");
  const composer = useRef<HTMLTextAreaElement>(null);
  const transcript = useRef<HTMLDivElement>(null);
  const submitting = useRef(false);
  const retry = useRef<{ chat: string; request: string; contents: string } | null>(null);
  const chat = current.data;
  const turns = chat?.turns;
  const operation = chosenOperation || turns?.at(-1)?.operation || "assist";
  const readyProviders = Object.entries(providers).filter(([id]) => settings.data?.providers[id]);
  const defaultProvider = settings.data?.preferences.ai_provider ?? "";
  const provider = chat?.provider || providerChoice || (settings.data?.providers[defaultProvider] ? defaultProvider : "");
  const includeWorkspace = chat?.use_workspace ?? workspaceChoice;
  const ready = Boolean(provider && settings.data?.providers[provider]);
  const openClawSelected = provider === "openclaw";
  const turnCount = turns?.length ?? 0;
  const chatStarted = Boolean(chatId || pending);

  useEffect(() => {
    const panel = transcript.current;
    if (panel) panel.scrollTop = panel.scrollHeight;
  }, [turnCount, pending]);

  function saveToCache(saved: Chat) {
    cache.setQueryData(["/ai/chats/" + saved.id], saved);
    void cache.invalidateQueries({ queryKey: chatsKey });
    void cache.invalidateQueries({ queryKey: ["/ai"] });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!ready || !prompt.trim() || editing || submitting.current || (chatId && !chat)) return;
    submitting.current = true;
    onWaiting(true);
    const request = prompt.trim();
    const location = window.location.href;
    const contents = JSON.stringify({ request, operation, provider, includeWorkspace, revision: chat?.revision ?? 0 });
    const previous = retry.current;
    const ids = previous?.contents === contents ? previous : {
      chat: chatId ?? previous?.chat ?? crypto.randomUUID(),
      request: crypto.randomUUID(),
      contents,
    };
    retry.current = ids;
    setPrompt("");
    setPending(request);
    const result = await action.run(() => send<Chat>("/ai/chats/" + ids.chat + "/turns", {
      prompt: request,
      operation,
      request_id: ids.request,
      revision: chat?.revision ?? 0,
      provider,
      use_workspace: !openClawSelected && includeWorkspace,
    }), "", false);
    if (result) {
      retry.current = null;
      saveToCache(result);
      if (!chatId && window.location.href === location) onCreated(result.id);
    } else {
      setPrompt(request);
      if (chatId) void current.refetch();
      else void cache.invalidateQueries({ queryKey: chatsKey });
    }
    setPending("");
    submitting.current = false;
    onWaiting(false);
  }

  async function saveEdit() {
    if (!chat || !editing || !editing.reply.trim() || submitting.current) return;
    submitting.current = true;
    onWaiting(true);
    const result = await action.run(() => send<Chat>("/ai/chats/" + chat.id + "/turns/" + editing.id, {
      revision: chat.revision,
      reply: editing.reply,
    }, "PATCH"), "", false);
    if (result) {
      saveToCache(result);
      setEditing(null);
    } else {
      void current.refetch();
    }
    submitting.current = false;
    onWaiting(false);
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
    <div className={styles.chatColumn}>
      <section className={styles.chat} aria-label="MailPilot chat">
        <header className={styles.header}>
          <span className={styles.identity}><span className="icon-box"><Sparkles size={18} aria-hidden="true" /></span><strong>{chat?.title || "New conversation"}</strong></span>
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
          {chatId && <QueryStatus pending={current.isPending} error={current.error} retry={() => void current.refetch()} />}
          {turns?.map((turn) => <div key={turn.id} className={styles.turn}>
            <div className={styles.userMessage}><span>You</span><p>{turn.prompt}</p></div>
            <div className={styles.reply}>
              <span className={styles.replyLabel}><Sparkles size={15} aria-hidden="true" /> MailPilot</span>
              {editing?.id === turn.id ? <textarea aria-label="Edit response" autoFocus value={editing.reply}
                readOnly={action.busy} maxLength={50000} onChange={(event) => setEditing({ id: turn.id, reply: event.target.value })} />
                : <p>{turn.reply}</p>}
              <div className={styles.replyActions}>
                {editing?.id === turn.id ? <>
                  <Button variant="outline" disabled={action.busy || !editing.reply.trim()} onClick={() => void saveEdit()}>Save changes</Button>
                  <Button variant="ghost" disabled={action.busy} onClick={() => setEditing(null)}>Cancel</Button>
                </> : <Button variant="ghost" disabled={action.busy || Boolean(editing)} onClick={() => setEditing({ id: turn.id, reply: turn.reply })}>Edit response</Button>}
                <Button variant="ghost" onClick={() => void copy(turn.reply)}>Copy</Button>
              </div>
            </div>
          </div>)}
          {pending && <div className={styles.turn}>
            <div className={styles.userMessage}><span>You</span><p>{pending}</p></div>
            <p className={styles.replyLabel}><Sparkles size={15} aria-hidden="true" /> MailPilot is drafting…</p>
          </div>}
        </div>
        <form className={styles.composer} data-provider-ready={ready} onSubmit={submit}>
          <div className={styles.composerOptions}>
            <div className={styles.controls}>
              <label>Action<select value={operation} disabled={action.busy} onChange={(event) => setOperation(event.target.value)}>
                <option value="assist">Ask a question</option><option value="generate">Draft email</option>
                <option value="rewrite">Rewrite</option><option value="summarize">Summarize</option><option value="classify">Classify</option>
              </select></label>
              {chat && <small className={styles.savedProvider}>{providers[chat.provider as keyof typeof providers] ?? chat.provider}
                {!ready && " · Unavailable"}</small>}
              {!chatId && readyProviders.length > 0 && <label>Provider<select required disabled={chatStarted} value={ready ? provider : ""} onChange={(event) => setProviderChoice(event.target.value)}>
                <option value="" disabled>Choose a provider</option>
                {readyProviders.map(([id, label]) => <option value={id} key={id}>{label}</option>)}
              </select></label>}
            </div>
            {openClawSelected ? <small>OpenClaw receives messages from this chat. Leave out synced email and other private data.</small> :
              <label className="check"><input type="checkbox" checked={includeWorkspace} disabled={chatStarted} onChange={(event) => setIncludeWorkspace(event.target.checked)} />
                Include recent mailbox and application data</label>}
            <QueryStatus pending={settings.isPending} error={settings.error} retry={() => void settings.refetch()} />
            {settings.data && readyProviders.length === 0 && <p className="muted">Ask the server operator to configure a provider. <Link href="/workspace/settings/ai">AI Configuration</Link></p>}
          </div>
          <Feedback action={action} />
          <div className={styles.input}>
            <textarea aria-label="Message MailPilot" placeholder={chatStarted ? "Ask a follow-up…" : "Message MailPilot…"}
              ref={composer} maxLength={15000} value={prompt} readOnly={action.busy}
              onChange={(event) => setPrompt(event.target.value)} onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  event.currentTarget.form?.requestSubmit();
                }
              }} />
            <Button type="submit" disabled={action.busy || !ready || !prompt.trim() || Boolean(editing) || Boolean(chatId && !chat)}
              aria-label="Send message"><ArrowUp size={19} aria-hidden="true" /></Button>
          </div>
          <span role="status" className={styles.status}>{copyStatus}</span>
        </form>
      </section>
      {!compact && <details className={styles.history}>
        <summary><History size={16} aria-hidden="true" /> Generation history</summary>
        <div className={styles.historyList}>
          <QueryStatus pending={history.isPending} error={history.error} retry={() => void history.refetch()} />
          {history.data?.length === 0 && <small>No saved responses yet.</small>}
          {history.data?.map((item) => <details key={item.id}>
            <summary><FileText size={15} aria-hidden="true" /><span>{item.operation} · {item.provider}<small>{formatDate(item.created_at)}</small></span></summary>
            <p>{item.output}</p>
          </details>)}
        </div>
      </details>}
    </div>
  </>;
}
