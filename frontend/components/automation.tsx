"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, GitBranch, Plus, Workflow as WorkflowIcon } from "lucide-react";
import { formatDate, send } from "@/lib/api";
import { localTime, useAction, useData } from "@/lib/data";
import Link from "next/link";
import { Feedback, Table } from "./forms";
import { Button } from "./ui/button";
import { Empty, Heading, QueryStatus } from "./states";

type Node = { type: string; value: string; on_false?: number | null; at?: string | null };
type Workflow = { id: string; name: string; active: boolean; nodes: Node[] };
type Execution = { id: string; workflow_id: string; status: string; created_at: string; detail: { nodes: string[]; draft_id?: string; due_at?: string; error?: string } };
const choices = { keyword: "Subject contains", status: "Application status matches", no_reply: "No reply received",
  notify: "Notify user", draft: "Create draft", category: "Categorize email", update_application: "Update application",
  followup: "Prepare follow-up", delay: "Wait", approval: "Request review" };
const conditional = new Set(["keyword", "status", "no_reply"]);
const nodeLabel = (kind: string) => choices[kind as keyof typeof choices] ?? (kind === "trigger" ? "Trigger" : "End");
const statusChoices = ["Interested", "Not Applied", "Applied", "Email Sent", "HR Responded", "Assessment Received",
  "Interview Scheduled", "Interview Completed", "Offer Received", "Rejected", "No Response"];
const categoryChoices = ["General", "Recruiters", "Internship Opportunities", "Job Opportunities", "Interviews", "Assessments", "Offers", "Personal"];
const initial = [{ type: "trigger", value: "manual" }, { type: "end", value: "" }];

export function AutomationPage({ mode }: { mode: "builder" | "rules" | "history" }) {
  const workflows = useData<Workflow[]>("/workflows");
  const history = useData<Execution[]>("/automation", mode === "history");
  const action = useAction();
  const [selected, setSelected] = useState<Workflow>();
  const [name, setName] = useState("");
  const [active, setActive] = useState(false);
  const [nodes, setNodes] = useState<Node[]>(initial);
  const [newType, setNewType] = useState("notify");
  const [dragged, setDragged] = useState<number | null>(null);
  function edit(row?: Workflow) {
    setSelected(row); setName(row?.name ?? ""); setActive(row?.active ?? false); setNodes(row?.nodes ?? initial);
  }
  function move(from: number, to: number) {
    if (from <= 0 || to <= 0 || to >= nodes.length - 1 || from >= nodes.length - 1) return;
    const next = [...nodes];
    const [node] = next.splice(from, 1); next.splice(to, 0, node); setNodes(updateTargets(next));
  }
  function updateTargets(next: Node[]) {
    return next.map((node, index) => {
      if (node.on_false == null) return node;
      const target = next.indexOf(nodes[node.on_false]);
      return { ...node, on_false: target > index ? target : null };
    });
  }
  function update(index: number, values: Partial<Node>) {
    setNodes(nodes.map((node, current) => current === index ? { ...node, ...values } : node));
  }
  if (mode === "history") return <><Heading title="Execution History" detail="Review completed, filtered, and approval-pending runs." />
    <section className="card"><QueryStatus pending={history.isPending} error={history.error} />
      {history.data && (history.data.length ? <Table columns={["Workflow", "Status", "Steps", "Time", "Actions"]}>{history.data.map((item) => <tr key={item.id}>
        <td>{workflows.data?.find((row) => row.id === item.workflow_id)?.name ?? item.workflow_id}</td><td>{item.status.replaceAll("_", " ")}</td>
        <td>{item.detail.nodes.map(nodeLabel).join(" → ") || item.detail.error}</td>
        <td>{formatDate(item.created_at)}{item.detail.due_at && <small> · resumes {formatDate(item.detail.due_at + "Z")}</small>}</td>
        <td><div className="actions">{item.detail.draft_id && <Link href={"/workspace/compose/" + item.detail.draft_id}>Review draft</Link>}
          {item.status === "awaiting_review" && <><Button variant="outline" disabled={action.busy} onClick={() => {
            if (window.confirm("Continue this workflow from the review step?")) void action.run(() => send("/automation/" + item.id + "/review", { approve: true }), "Workflow continued.");
          }}>Continue</Button><Button variant="ghost" disabled={action.busy} onClick={() => {
            if (window.confirm("Cancel this workflow execution?")) void action.run(() => send("/automation/" + item.id + "/review", { approve: false }), "Workflow cancelled.");
          }}>Cancel</Button></>}</div></td></tr>)}</Table> : <Empty>Run or trigger a workflow to see execution history.</Empty>)}
      <Feedback action={action} /></section></>;
  return <><Heading title={mode === "rules" ? "Automation Rules" : "Workflow Builder"} detail="Set up events, conditions, notifications, and drafts that wait for review." />
    <div className="grid-two"><section className="card"><h2>Saved workflows</h2>
      <QueryStatus pending={workflows.isPending} error={workflows.error} />
      {workflows.data && (workflows.data.length ? workflows.data.map((row) => <div className="resource-row" key={row.id}><WorkflowIcon size={18} />
        <div><strong>{row.name}</strong><br /><small>{row.active ? "Active" : "Inactive"} · {row.nodes[0].value.replaceAll("_", " ")}</small></div>
        <div className="actions">{mode === "builder" && <Button variant="outline" onClick={() => edit(row)}>Edit</Button>}
          <Button variant="ghost" disabled={action.busy} onClick={async () => {
            const result = await action.run(() => send<Workflow>("/workflows/" + row.id, { ...row, active: !row.active }, "PUT"), "Workflow updated.");
            if (result && selected?.id === result.id) edit(result);
          }}>{row.active ? "Deactivate" : "Activate"}</Button>
          {row.active && row.nodes[0].value === "manual" && <Button variant="ghost" disabled={action.busy} onClick={() => void action.run(() =>
            send("/workflows/" + row.id + "/run", {}), "Workflow run recorded.")}>Run</Button>}</div>
      </div>) : <Empty>Create a workflow to automate a recurring task.</Empty>)}
      <Feedback action={action} />
    </section>{mode === "builder" && <section className="card"><div className="resource-row"><h2>{selected ? "Edit workflow" : "New workflow"}</h2><Button variant="ghost" onClick={() => edit()}>Clear</Button></div>
      <form onSubmit={async (event) => {
        event.preventDefault();
        const value = await action.run(() => send<Workflow>(selected ? "/workflows/" + selected.id : "/workflows", { name, active, nodes },
          selected ? "PUT" : "POST"), "Workflow saved.");
        if (value) edit(value);
      }}><label>Name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="check"><input type="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} /> Active</label>
        <div className="workflow-canvas">{nodes.map((node, index) => <div key={index} className="workflow-node" draggable={index > 0 && index < nodes.length - 1}
          onDragStart={(event) => { event.dataTransfer.effectAllowed = "move"; setDragged(index); }} onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); if (dragged !== null) move(dragged, index); setDragged(null); }}>
          <div className="actions"><GitBranch size={15} /><strong>{nodeLabel(node.type)}</strong></div>
          {node.type === "trigger" ? <><select aria-label="Trigger" value={node.value} onChange={(event) => update(index, { value: event.target.value })}>
            <option value="manual">Manual</option><option value="message">New email</option><option value="recruiter_reply">Recruiter reply</option>
            <option value="application_sent">Application sent</option><option value="followup_due">Follow-up due</option><option value="scheduled">Scheduled time</option></select>
            {node.value === "scheduled" && <label>Start time<input required type="datetime-local" value={localTime(node.at)} onChange={(event) =>
              update(index, { at: event.target.value ? new Date(event.target.value).toISOString() : null })} /></label>}</> :
            node.type !== "end" && <>
              {["status", "update_application", "category"].includes(node.type) ? <select aria-label="Node value" required value={node.value} onChange={(event) =>
                update(index, { value: event.target.value })}><option value="">Choose a value</option>
                {(node.type === "category" ? categoryChoices : statusChoices).map((item) => <option key={item}>{item}</option>)}</select> :
                !["approval", "no_reply"].includes(node.type) && <input aria-label={["delay", "followup"].includes(node.type) ? "Days" : "Node value"}
                  type={["delay", "followup"].includes(node.type) ? "number" : "text"} min={1} max={180} value={node.value} required onChange={(event) => update(index, { value: event.target.value })} />}
              {conditional.has(node.type) && <label>If false<select value={node.on_false ?? ""} onChange={(event) =>
                update(index, { on_false: event.target.value === "" ? null : Number(event.target.value) })}><option value="">End this run</option>
                {nodes.map((item, target) => target > index && <option key={target} value={target}>Step {target + 1} · {nodeLabel(item.type)}</option>)}</select></label>}
              <div className="actions"><Button variant="ghost" aria-label="Move node up" onClick={() => move(index, index - 1)}><ArrowUp size={14} /></Button>
                <Button variant="ghost" aria-label="Move node down" onClick={() => move(index, index + 1)}><ArrowDown size={14} /></Button>
                <Button variant="ghost" onClick={() => setNodes(updateTargets(nodes.filter((_, position) => position !== index)))}>Remove</Button></div></>}
        </div>)}</div>
        <div className="actions"><select aria-label="New node type" value={newType} onChange={(event) => setNewType(event.target.value)}>
          {Object.entries(choices).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
          <Button variant="outline" disabled={nodes.length >= 12} onClick={() => setNodes([...nodes.slice(0, -1), { type: newType, value: "" }, nodes[nodes.length - 1]])}><Plus size={15} /> Add node</Button></div>
        <div><Button type="submit" disabled={action.busy}>Save workflow</Button></div>
      </form>
    </section>}</div>
  </>;
}
