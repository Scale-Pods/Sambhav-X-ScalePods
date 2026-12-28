"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Plus, X } from "lucide-react";
import { AREAS, ROLE_AREAS, ROLES } from "@/lib/access";
import type { Area, Person, Place } from "@/lib/team";
import { shownId } from "@/lib/userId";
import { removeLogin, savePerson, setPassword, type Result } from "./actions";
import { askYes } from "@/lib/ask";

const box = "w-full rounded-md border border-line bg-field px-2.5 py-2 text-[0.92rem] text-ink";
const label = "block text-[0.82rem] font-medium text-muted";
const heading = "font-display text-[1.02rem] font-bold tracking-[-0.01em]";
const card = "rounded-lg border border-line bg-card p-4 sm:p-5";
const main = "rounded-md bg-brand px-4 py-2 text-[0.9rem] font-semibold text-white hover:bg-brand-dark disabled:opacity-60";
const plain = "rounded-md border border-line px-3.5 py-2 text-[0.88rem] font-semibold text-ink hover:bg-surface disabled:opacity-60";

function Secret({ value, onChange, placeholder, name }: { value: string; onChange: (v: string) => void; placeholder: string; name: string }) {
  const [show, setShow] = useState(false);
  return (
    <span className="relative block">
      <input type={show ? "text" : "password"} value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} aria-label={name} autoComplete="new-password" maxLength={72} className={box + " pr-11"} />
      <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1.5 text-muted hover:text-ink">
        {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
      </button>
    </span>
  );
}

export function PersonForm({ person, places, self }: { person: Person | null; places: Place[]; self: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ good: boolean; text: string } | null>(null);
  const [name, setName] = useState(person?.full_name ?? "");
  const [role, setRole] = useState(person?.role ?? "sales");
  const [active, setActive] = useState(person?.active ?? true);
  const [sections, setSections] = useState<string[]>(person ? (person.sections ?? AREAS.map((a) => a[0])) : ROLE_AREAS.sales);
  const [areas, setAreas] = useState<Area[]>(person?.areas ?? []);
  const [userId, setUserId] = useState(shownId(person?.email ?? null));
  const [password, setPass] = useState("");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");

  const boss = role === "owner" || role === "admin";
  const hasLogin = !!person?.auth_user_id;
  const states = [...new Set(places.map((p) => p.state))];
  const towns = places.filter((p) => p.state === state && p.city);
  const count = (a: Area) => places.filter((p) => p.state === a.state && (a.city === null || p.city === a.city)).reduce((s, p) => s + p.n, 0);
  const said = (r: Result) => setMsg(r.ok ? { good: true, text: r.note ?? "Done." } : { good: false, text: r.error });

  function chooseRole(next: string) {
    setRole(next);
    if (!person && ROLE_AREAS[next]) setSections(ROLE_AREAS[next]);
  }
  function addArea() {
    if (!state) return;
    const next: Area = { state, city: city || null };
    setAreas((list) => {
      // a whole state replaces its towns; a town is not added under a state that is already whole
      if (next.city === null) return [...list.filter((a) => a.state !== next.state), next];
      return list.some((a) => a.state === next.state && (a.city === null || a.city === next.city)) ? list : [...list, next];
    });
    setCity("");
  }
  function save() {
    setMsg(null);
    start(async () => {
      const r = await savePerson({ id: person?.id ?? null, fullName: name, role, active, sections: boss ? null : sections, areas, userId, password });
      said(r);
      if (r.ok) setPass("");
      if (r.id && !person) router.replace(`/team/${r.id}`);
      router.refresh();
    });
  }

  return (
    <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <section className={card}>
        <h2 className={heading}>Person</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={label}>Name<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} className={box + " mt-1"} /></label>
          <label className={label}>Role
            <select value={role} onChange={(e) => chooseRole(e.target.value)} disabled={self} className={box + " mt-1"}>
              {ROLES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
            <span className="mt-1 block font-normal">{self ? "You cannot change your own role." : ROLES.find(([v]) => v === role)?.[2]}</span>
          </label>
        </div>
      </section>

      <section className={card}>
        <h2 className={heading}>Sign-in</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={label}>Email or user ID
            <input value={userId} onChange={(e) => setUserId(e.target.value)} readOnly={hasLogin} autoCapitalize="none" spellCheck={false} autoComplete="off" placeholder="for example ronik" className={box + " mt-1" + (hasLogin ? " opacity-70" : "")} />
          </label>
          {!hasLogin && <label className={label}>Password<span className="mt-1 block"><Secret value={password} onChange={setPass} placeholder="At least 8 characters" name="Password" /></span></label>}
        </div>
        {!hasLogin && <p className="mt-2 text-[0.84rem] text-muted">Leave the password empty to save the person without a login and add it later.</p>}
        {hasLogin && (
          <div className="mt-3 space-y-3">
            <p className="text-[0.86rem] text-muted">{person!.last_in ? `Last signed in ${person!.last_in}.` : "Has not signed in yet."}</p>
            <label className="flex items-center gap-2 text-[0.92rem]"><input type="checkbox" checked={active} disabled={self} onChange={(e) => setActive(e.target.checked)} className="h-4 w-4 accent-brand" /> Can sign in <span className="text-muted">(untick and save to switch this person off)</span></label>
            <div className="flex flex-wrap items-end gap-2">
              <span className="w-full sm:w-72"><Secret value={password} onChange={setPass} placeholder="New password" name="New password" /></span>
              <button type="button" disabled={pending || !password} className={plain} onClick={() => start(async () => { const r = await setPassword(person!.id, password); said(r); if (r.ok) setPass(""); })}>Set new password</button>
              {!self && <button type="button" disabled={pending} className="rounded-md px-3 py-2 text-[0.86rem] font-semibold text-bad hover:bg-bad-soft disabled:opacity-60"
                onClick={async () => { if (await askYes(`Remove the login of ${person!.full_name}? They can be given a new one later.`, "Remove login", true)) start(async () => { said(await removeLogin(person!.id)); router.refresh(); }); }}>Remove login</button>}
            </div>
          </div>
        )}
      </section>

      <section className={card}>
        <h2 className={heading}>What they can see</h2>
        {boss ? <p className="mt-2 text-[0.92rem] text-muted">The owner and administrators see everything and can manage staff.</p> : (
          <>
            <div className="mt-2 flex gap-3 text-[0.84rem]">
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => setSections(AREAS.map((a) => a[0]))}>Tick all</button>
              <button type="button" className="font-medium text-brand hover:underline" onClick={() => setSections([])}>Untick all</button>
            </div>
            <div className="mt-2 grid gap-x-6 gap-y-2.5 sm:grid-cols-2 xl:grid-cols-3">
              {AREAS.map(([key, title, what]) => (
                <label key={key} className="flex items-start gap-2.5">
                  <input type="checkbox" checked={sections.includes(key)} onChange={(e) => setSections((s) => (e.target.checked ? [...s, key] : s.filter((x) => x !== key)))} className="mt-1 h-4 w-4 shrink-0 accent-brand" />
                  <span className="text-[0.92rem] font-semibold">{title}<span className="block text-[0.8rem] font-normal text-muted">{what}</span></span>
                </label>
              ))}
            </div>
            <p className="mt-3 text-[0.82rem] text-muted">The home page shows only these parts. Forecasting appears when Stock, Orders and Invoices are all ticked. Connectors, Sheet view and this page are for the owner and administrators.</p>
          </>
        )}
      </section>

      {!boss && sections.includes("market") && (
        <section className={card}>
          <h2 className={heading}>Market states and towns</h2>
          <p className="mt-1 text-[0.86rem] text-muted">They see every company in the states and towns added here, and can record calls and visits for them.</p>
          <div className="mt-3 flex flex-wrap items-end gap-2">
            <label className={label + " w-full sm:w-64"}>State
              <select value={state} onChange={(e) => { setState(e.target.value); setCity(""); }} className={box + " mt-1"}>
                <option value="">Choose a state</option>
                {states.map((s) => <option key={s} value={s}>{s} ({count({ state: s, city: null }).toLocaleString("en-IN")})</option>)}
              </select>
            </label>
            <label className={label + " w-full sm:w-64"}>Town
              <select value={city} onChange={(e) => setCity(e.target.value)} disabled={!state} className={box + " mt-1"}>
                <option value="">All towns</option>
                {towns.map((t) => <option key={t.city} value={t.city!}>{t.city} ({t.n})</option>)}
              </select>
            </label>
            <button type="button" onClick={addArea} disabled={!state} className={plain + " inline-flex items-center gap-1.5"}><Plus className="h-4 w-4" /> Add</button>
          </div>
          {areas.length > 0 ? (
            <ul className="mt-3 flex flex-wrap gap-2">
              {areas.map((a) => (
                <li key={`${a.state}|${a.city}`} className="inline-flex items-center gap-1.5 rounded-full border border-line bg-field py-1 pl-3 pr-1.5 text-[0.86rem]">
                  {a.city ? `${a.city}, ${a.state}` : `${a.state}, all towns`} <span className="text-muted">· {count(a).toLocaleString("en-IN")}</span>
                  <button type="button" aria-label={`Remove ${a.city ?? a.state}`} onClick={() => setAreas((l) => l.filter((x) => x !== a))} className="rounded-full p-0.5 text-muted hover:bg-surface hover:text-bad"><X className="h-3.5 w-3.5" /></button>
                </li>
              ))}
            </ul>
          ) : <p className="mt-3 text-[0.86rem] text-muted">No states or towns yet.</p>}
          {person && (
            <p className="mt-3 text-[0.86rem] text-muted">
              Companies given to them one by one: <b className="text-ink">{person.assigned}</b>. <Link href={person.assigned ? `/market?who=${person.id}` : "/market"} className="font-medium text-brand hover:underline">{person.assigned ? "See them on the Market page" : "Assign companies on the Market page"}</Link>
            </p>
          )}
        </section>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={pending} className={main}>{pending ? "Saving…" : person ? "Save changes" : "Add person"}</button>
        {msg && <span role="status" className={"text-[0.9rem] font-medium " + (msg.good ? "text-ok" : "text-bad")}>{msg.text}</span>}
      </div>
    </form>
  );
}
