import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { api } from "./api";

export type Contact = { id: string; name: string; email: string; company: string; role: string; details: Record<string,string> };
export type Document = { id: string; name: string; category: string; size: number; version: number; media_type: string };
export type Template = { id: string; name: string; category: string; subject: string; body: string };
export type Account = { id: string; email: string; provider: "gmail" | "outlook" };
export type Accounts = { accounts: Account[]; configured: Record<string, boolean>; sandbox: boolean };
export type Preferences = { ai_provider: string; default_resume: string; default_template: string; interval_seconds: number; daily_limit: number; notifications: boolean; followup_days: number[] };
export type Settings = { preferences: Preferences; providers: Record<string, boolean>; sandbox: boolean };
export type Message = {
  id: string; account_id: string | null; sender: string; recipients: string[]; cc: string[];
  bcc: string[]; subject: string; body: string; body_format: "plain" | "markdown"; folder: string; category: string; read: boolean;
  starred: boolean; created_at: string; scheduled_at?: string; attachment_ids: string[];
  thread?: Message[]; error?: string; related_application?: { id: string; title: string; company: string };
};

export function useData<T>(path: string, enabled = true, interval?: number) {
  return useQuery({ queryKey: [path], queryFn: () => api<T>(path), enabled, refetchInterval: interval });
}

export function useAction() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const cache = useQueryClient();
  async function run<T>(work: () => Promise<T>, success: string | ((value: T) => string) = "", refresh = true) {
    setBusy(true); setError(""); setMessage("");
    try {
      const value = await work();
      setMessage(typeof success === "function" ? success(value) : success);
      if (refresh) void cache.invalidateQueries();
      return value;
    } catch (reason) {
      setError((reason as Error).message);
      return undefined;
    } finally { setBusy(false); }
  }
  return { busy, message, error, run };
}

export function localTime(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}
