"use client";

import type { ReactNode } from "react";
import { Button } from "./ui/button";

export function Heading({ title, detail, action }: { title: string; detail?: string; action?: ReactNode }) {
  return <div className="content-header"><div><h1>{title}</h1>{detail && <p>{detail}</p>}</div>{action}</div>;
}

export function QueryStatus({ pending, error, retry }: { pending?: boolean; error?: Error | null; retry?: () => void }) {
  if (pending) return <div className="card muted" role="status">Loading workspace data…</div>;
  if (!error) return null;
  return <div className="card" role="alert"><p className="feedback error">{error.message}</p>{retry && <div><Button variant="outline" onClick={retry}>Try again</Button></div>}</div>;
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
