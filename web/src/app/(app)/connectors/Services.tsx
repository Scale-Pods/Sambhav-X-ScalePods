"use client";

import { useState, useTransition } from "react";
import { PRESETS } from "@/lib/connect/presets";
import type { Connector } from "@/lib/connect/store";
import { connectCustom, connectPreset, disconnect, limitConnector, refreshFunctions, switchConnector, type Result } from "./actions";

const field = "w-full rounded-md border border-line bg-field px-2.5 py-1.5 text-[0.88rem] text-ink";
const btn = "rounded-md bg-brand px-3 py-1.5 text-[0.85rem] font-medium text-white hover:bg-brand-dark disabled:opacity-50";
const plain = "rounded-md border border-line px-3 py-1.5 text-[0.85rem] font-medium text-ink hover:border-brand disabled:opacity-50";
const card = "rounded-xl border border-line bg-card p-5";

function useAction() {
  const [res, setRes] = useState<Result | null>(null);
  const [busy, go] = useTransition();
  return { busy, run: (f: () => Promise<Result>, after?: () => void) => go(async () => { const r = await f(); setRes(r); if (r.ok) after?.(); }), note: res ? <p role="status" className={"mt-2 text-[0.82rem] " + (res.ok ? "text-ok" : "text-bad")}>{res.ok ? res.message : res.error}</p> : null };
}

function Connected({ c }: { c: Connector }) {
  const [limit, setLimit] = useState(String(c.daily_limit));
  const { busy, run, note } = useAction();
  return (
    <div className="mt-3 space-y-3 text-[0.88rem]">
      <p className="text-muted">{c.functions} functions · {c.used_today} of {c.daily_limit} uses today</p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-muted" htmlFor={`limit-${c.id}`}>Most uses in a day</label>
        <input id={`limit-${c.id}`} type="number" min={0} max={10000} className={field + " !w-24"} value={limit} onChange={(e) => setLimit(e.target.value)} />
        <button type="button" className={plain} disabled={busy} onClick={() => run(() => limitConnector(c.id, Number(limit)))}>Save</button>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={c.enabled ? plain : btn} disabled={busy} onClick={() => run(() => switchConnector(c.id, !c.enabled))}>{c.enabled ? "Switch off" : "Switch on"}</button>
        <button type="button" className={plain} disabled={busy} onClick={() => run(() => refreshFunctions(c.id))}>Check again</button>
        <button type="button" className={plain} disabled={busy} onClick={() => { if (window.confirm(`Remove ${c.name} and its saved key?`)) run(() => disconnect(c.id)); }}>Remove</button>
      </div>
      {note}
    </div>
  );
}

function Preset({ p, c }: { p: (typeof PRESETS)[number]; c?: Connector }) {
  const [key, setKey] = useState("");
  const { busy, run, note } = useAction();
  return (
    <div className={card}>
      <Title name={p.name} c={c} />
      <p className="mt-2 text-[0.88rem] leading-relaxed text-muted">{p.what}</p>
      {c ? <Connected c={c} /> : (
        <form className="mt-3" onSubmit={(e) => { e.preventDefault(); run(() => connectPreset(p.id, key), () => setKey("")); }}>
          <label className="text-[0.82rem] text-muted" htmlFor={`key-${p.id}`}>API key (<a className="text-brand hover:underline" href={p.keyFrom} target="_blank" rel="noreferrer">{p.keyHelp}</a>)</label>
          <div className="mt-1 flex gap-2">
            <input id={`key-${p.id}`} type="password" autoComplete="off" className={field} value={key} onChange={(e) => setKey(e.target.value)} />
            <button className={btn} disabled={busy || !key.trim()}>{busy ? "Checking…" : "Connect"}</button>
          </div>
        </form>
      )}
      {!c && note}
    </div>
  );
}

const Title = ({ name, c }: { name: string; c?: Connector }) => (
  <div className="flex items-center justify-between gap-3">
    <h3 className="font-display text-[1rem] font-bold text-ink">{name}</h3>
    <span className={"text-[0.8rem] font-semibold " + (c?.enabled ? "text-ok" : "text-muted")}>{c ? (c.enabled ? "Connected" : "Switched off") : "Not connected"}</span>
  </div>
);

function Custom() {
  const [f, setF] = useState({ name: "", url: "", header: "", key: "" });
  const { busy, run, note } = useAction();
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <div className={card}>
      <h3 className="font-display text-[1rem] font-bold text-ink">Add another service</h3>
      <p className="mt-2 text-[0.88rem] leading-relaxed text-muted">Any service that offers an MCP server and an API key. Add only services you trust: Digital Brain sends them what it is asked to look up.</p>
      <form className="mt-3 space-y-2" onSubmit={(e) => { e.preventDefault(); run(() => connectCustom(f.name, f.url, f.header, f.key), () => setF({ name: "", url: "", header: "", key: "" })); }}>
        <input aria-label="Service name" placeholder="Name" className={field} value={f.name} onChange={set("name")} />
        <input aria-label="MCP server address" placeholder="MCP server address (https://…)" className={field} value={f.url} onChange={set("url")} />
        <input aria-label="Header name" placeholder="Header for the key (leave empty for Authorization)" className={field} value={f.header} onChange={set("header")} />
        <input aria-label="API key" type="password" autoComplete="off" placeholder="API key" className={field} value={f.key} onChange={set("key")} />
        <button className={btn} disabled={busy || !f.name.trim() || !f.url.trim() || !f.key.trim()}>{busy ? "Checking…" : "Connect"}</button>
      </form>
      {note}
    </div>
  );
}

export function Services({ connectors }: { connectors: Connector[] }) {
  const others = connectors.filter((c) => !PRESETS.some((p) => p.id === c.id));
  return (
    <div className="grid items-start gap-4 md:grid-cols-2 xl:grid-cols-3">
      {PRESETS.map((p) => <Preset key={p.id} p={p} c={connectors.find((c) => c.id === p.id)} />)}
      {others.map((c) => (
        <div key={c.id} className={card}>
          <Title name={c.name} c={c} />
          <p className="mt-2 break-all text-[0.82rem] text-muted">{c.url}</p>
          <Connected c={c} />
        </div>
      ))}
      <Custom />
    </div>
  );
}
