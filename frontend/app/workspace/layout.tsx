import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { WorkspaceShell } from "@/components/workspace-shell";
import type { ReactNode } from "react";
import type { User } from "@/lib/api";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const token = (await cookies()).get("mailpilot_session")?.value;
  if (!token || !/^[\w-]{30,150}$/.test(token)) redirect("/login");
  const base = (process.env.BACKEND_URL ?? "http://127.0.0.1:8000").replace(/\/+$/, "");
  const response = await fetch(base + "/api/users/me", {
    headers: { Cookie: "mailpilot_session=" + token }, cache: "no-store",
  }).catch(() => null);
  if (response?.status === 401) redirect("/login");
  if (!response?.ok) return <main className="content"><h1>Workspace unavailable</h1><p>The MailPilot API could not be reached. Reload this page to try again.</p></main>;
  const user: User = await response.json();
  return <WorkspaceShell user={user}>{children}</WorkspaceShell>;
}
