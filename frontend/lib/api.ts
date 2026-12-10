export type User = {
  id: string;
  email: string;
  name: string;
  profile: { phone?: string; skills?: string; title?: string; onboarded?: boolean };
  preferences: Record<string, unknown>;
};

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch("/api" + path, { ...options, headers, cache: "no-store" });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    const detail = Array.isArray(result.detail)
      ? result.detail.map((item: { msg: string }) => item.msg).join(". ")
      : result.detail;
    throw new ApiError(response.status, detail || "The request could not be completed.");
  }
  return response.status === 204 ? undefined as T : response.json();
}

export function send<T>(path: string, data: unknown, method = "POST") {
  return api<T>(path, { method, body: JSON.stringify(data) });
}

export function formatDate(date: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(date));
}
