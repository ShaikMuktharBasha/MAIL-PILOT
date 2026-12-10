"use client";

import type { ReactNode } from "react";
import type { useAction } from "@/lib/data";

export type Field = { key: string; label: string; type?: string; required?: boolean; options?: string[] };

export function Feedback({ action }: { action: ReturnType<typeof useAction> }) {
  return action.error ? <p role="alert" className="feedback error">{action.error}</p> :
    action.message ? <p role="status" className="feedback">{action.message}</p> : null;
}

export function Fields({ fields, values = {} }: { fields: Field[]; values?: Record<string, unknown> }) {
  return <div className="form-grid">{fields.map(({ key, label, type, required, options }) =>
    <label key={key}>{label}{options ? <select name={key} defaultValue={String(values[key] ?? options[0])} required={required}>
      {options.map((option) => <option key={option}>{option}</option>)}
    </select> : type === "textarea" ? <textarea name={key} defaultValue={String(values[key] ?? "")} required={required} /> :
      <input name={key} type={type ?? "text"} defaultValue={String(values[key] ?? "")} required={required} />}</label>)}</div>;
}

export function Table({ columns, children }: { columns: string[]; children: ReactNode }) {
  return <div className="table-wrap"><table><thead><tr>{columns.map((column, index) => <th key={index}>{column}</th>)}</tr></thead><tbody>{children}</tbody></table></div>;
}

export function Checks({ items, selected, onChange }: {
  items: { id: string; label: string }[]; selected: string[]; onChange: (ids: string[]) => void;
}) {
  return <div className="check-list">{items.map(({ id, label }) =>
    <label className="check" key={id}><input type="checkbox" checked={selected.includes(id)} onChange={(event) =>
      onChange(event.target.checked ? [...selected, id] : selected.filter((value) => value !== id))} />{label}</label>)}</div>;
}
