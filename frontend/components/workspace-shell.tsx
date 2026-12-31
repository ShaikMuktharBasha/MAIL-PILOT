"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, ChevronRight, Menu, Moon, PanelLeft, Search, Sun, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, type User } from "@/lib/api";
import { areaFor, destinations, sharedNavigation, titleFor, workspaceAreas, workspacePath } from "@/lib/navigation";
import { Brand } from "./brand";
import { AssistantBubble, assistantPath } from "./assistant";
import { Button } from "./ui/button";

type Notice = { id: string; title: string; body: string; read: boolean };

export function WorkspaceShell({ children, user }: { children: ReactNode; user: User }) {
  const path = usePathname();
  const slug = path.replace(/^\/workspace\/?/, "");
  const area = areaFor(slug);
  const navigation = area ? [area, ...sharedNavigation] : sharedNavigation;
  const router = useRouter();
  const fullAssistant = useSearchParams().get("view") === "full";
  const client = useQueryClient();
  const [collapsed, setCollapsed] = useState(false);
  const [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(false);
  const [menu, setMenu] = useState<"profile" | "notifications" | null>(null);
  const [menuError, setMenuError] = useState("");
  const [query, setQuery] = useState("");
  const [assistantOpen, setAssistantOpen] = useState(false);
  const command = useRef<HTMLDialogElement>(null);
  const notifications = useQuery({ queryKey: ["/notifications"], queryFn: () => api<Notice[]>("/notifications"), enabled: menu === "notifications" && user.preferences.notifications !== false });
  useEffect(() => {
    const theme = localStorage.getItem("mailpilot-theme") === "dark";
    document.documentElement.dataset.theme = theme ? "dark" : "light";
    setDark(theme);
    const shortcut = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (command.current?.open) command.current.close();
        else command.current?.showModal();
      }
    };
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  useEffect(() => {
    if (path === assistantPath) setAssistantOpen(!fullAssistant);
  }, [path, fullAssistant]);

  function toggleTheme() {
    const mode = dark ? "light" : "dark";
    document.documentElement.dataset.theme = mode;
    localStorage.setItem("mailpilot-theme", mode);
    setDark(!dark);
  }

  return <div className={"workspace" + (collapsed ? " collapsed" : "") + (mobile ? " mobile-open" : "")}>
    <aside className="sidebar">
      <div className="sidebar-head"><Link href="/workspace/email" onClick={() => setMobile(false)}><Brand /></Link>
        <Button variant="ghost" className="icon-button" aria-label={mobile ? "Close navigation" : "Toggle sidebar"} onClick={() => mobile ? setMobile(false) : setCollapsed(!collapsed)}>{mobile ? <X size={17} /> : <PanelLeft size={17} />}</Button>
      </div>
      <nav className="workspace-sections" aria-label="Workspace sections">
        {workspaceAreas.map(({ id, name, slug: landing, icon: Icon }) =>
          <Link key={id} className={"nav-link" + (area?.id === id ? " active" : "")}
            href={workspacePath(landing)} aria-current={area?.id === id ? "true" : undefined} title={name} aria-label={name}
            onClick={() => { setMobile(false); setMenu(null); }}>
            <Icon size={17} aria-hidden="true" /><span className="nav-text">{name}</span>
          </Link>)}
      </nav>
      <nav aria-label="Workspace navigation">{navigation.map((group) => <section key={group.name}>
        <h2>{group.name}</h2>
        {group.links.map(({ slug: itemSlug, title, icon: Icon }) => <Link
          key={itemSlug} href={workspacePath(itemSlug)} title={title} onClick={(event) => {
            setMobile(false);
            setMenu(null);
            if (itemSlug === "assistant" && !fullAssistant && !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey) {
              event.preventDefault();
              setAssistantOpen(true);
            }
          }}
          aria-current={slug === itemSlug ? "page" : undefined} className={"nav-link" + (slug === itemSlug ? " active" : "")}>
          <Icon size={15} /><span className="nav-text">{title}</span>
        </Link>)}
      </section>)}</nav>
    </aside>
    <div className="workspace-main">
      <header className="topbar">
        <div className="breadcrumbs">
          <Button variant="ghost" className="icon-button mobile-menu" aria-label="Open navigation" onClick={() => setMobile(true)}><Menu size={18} /></Button>
          <Link className="breadcrumb-root" href={workspacePath(area?.slug ?? "")}>{area?.name ?? "Workspace"}</Link><ChevronRight className="breadcrumb-root" size={13} /><strong>{titleFor(slug)}</strong>
        </div>
        <div className="toolbar">
          <Button variant="ghost" aria-label="Search workspace" onClick={() => command.current?.showModal()}><Search size={15} /><span className="search-label">Search <kbd>Ctrl K</kbd></span></Button>
          <Button variant="ghost" className="icon-button" aria-label="Toggle color theme" onClick={toggleTheme}>{dark ? <Sun size={17} /> : <Moon size={17} />}</Button>
          {user.preferences.notifications !== false && <Button variant="ghost" className="icon-button" aria-label="Notifications" onClick={() => setMenu(menu === "notifications" ? null : "notifications")}><Bell size={17} /></Button>}
          <Button variant="ghost" className="icon-button avatar" aria-label="Account menu" onClick={() => { setMenuError(""); setMenu(menu === "profile" ? null : "profile"); }}>{user.name.trim().slice(0, 2).toUpperCase()}</Button>
          {menu === "notifications" && <div className="popover"><h2>Notifications</h2>
            {notifications.isPending ? <p>Loading…</p> : notifications.isError ? <p>{notifications.error.message}</p> :
              notifications.data.length ? notifications.data.slice(0, 5).map((notice) => <div key={notice.id}><strong>{notice.title}</strong><p className="muted">{notice.body}</p></div>) : <p className="muted">You’re caught up.</p>}
            <Link href="/workspace/notifications" onClick={() => setMenu(null)}>View notifications</Link></div>}
          {menu === "profile" && <div className="popover"><strong>{user.name}</strong><small>{user.email}</small>
            <Link href="/workspace/settings/profile" onClick={() => setMenu(null)}>Profile settings</Link>
            {menuError && <p role="alert" className="feedback error">{menuError}</p>}
            <Button variant="outline" onClick={async () => {
              try { await api("/auth/logout", { method: "POST" }); client.clear(); router.replace("/login"); }
              catch (error) { setMenuError((error as Error).message); }
            }}>Sign out</Button>
          </div>}
        </div>
      </header>
      <main className="content">{children}</main>
    </div>
    <dialog ref={command} aria-label="Search workspace">
      <label>Find a page<input autoFocus value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search pages…" /></label>
      <div className="command-links">{destinations.filter((item) => item.title.toLowerCase().includes(query.toLowerCase())).map(({ slug: destination, title, icon: Icon }) =>
        <Link className="nav-link" href={workspacePath(destination)} key={destination} onClick={() => { command.current?.close(); setQuery(""); }}><Icon size={15} />{title}</Link>)}</div>
      <Button variant="ghost" onClick={() => command.current?.close()}>Close</Button>
    </dialog>
    <AssistantBubble open={assistantOpen} onOpenChange={setAssistantOpen} userId={user.id} />
  </div>;
}
