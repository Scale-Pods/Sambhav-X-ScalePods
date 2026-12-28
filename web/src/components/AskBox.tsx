"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { listen, type Answer, type Question } from "@/lib/ask";

type Asked = { q: Question; done: (a: Answer) => void; id: number };
let nextId = 0;

/** The app's own window for questions and notices (lib/ask.ts). It is a modal <dialog>, so it lies above every other panel, keeps the keyboard inside and closes with Esc.
 *  Kept in the page frame, once; a second question waits until the first is answered. */
export function AskBox() {
  const [list, setList] = useState<Asked[]>([]);
  useEffect(() => listen((q, done) => setList((l) => [...l, { q, done, id: ++nextId }])), []);
  const first = list[0];
  const answer = useCallback((a: Asked, value: Answer) => { setList((l) => l.filter((x) => x !== a)); a.done(value); }, []);
  return first ? <Box key={first.id} q={first.q} done={(v) => answer(first, v)} /> : null;
}

function Box({ q, done }: { q: Question; done: (a: Answer) => void }) {
  const box = useRef<HTMLDialogElement>(null);
  const over = useRef(false);
  const [value, setValue] = useState(q.input?.value ?? "");
  const title = useId(), text = useId();
  const empty = q.input !== undefined && value.trim() === "";
  const blocked = empty && !q.input?.emptyYes;

  const finish = (a: Answer) => {
    if (over.current) return;
    over.current = true;
    box.current?.close(); // gives the keyboard back to where it was
    done(a);
  };
  const last = useRef(finish);
  useEffect(() => { last.current = finish; });
  useEffect(() => {
    if (box.current && !box.current.open) { box.current.showModal(); box.current.querySelector<HTMLElement>("[data-first]")?.focus(); }
    const back = () => last.current(null); // the browser's Back button: the page the question was about is gone
    window.addEventListener("popstate", back);
    return () => window.removeEventListener("popstate", back);
  }, []);

  const field = "mt-1.5 w-full rounded-lg border border-line bg-field px-3 py-2 text-[1rem] text-ink placeholder:text-muted/80 focus:border-brand focus:outline-none sm:text-[0.95rem]";
  return (
    <dialog ref={box} aria-labelledby={title} aria-describedby={q.text ? text : undefined}
      onCancel={(e) => { e.preventDefault(); finish(null); }} onClose={() => finish(null)}
      onClick={(e) => { if (e.target === e.currentTarget && !q.input) finish(null); }}
      className={"mx-auto w-[min(28rem,calc(100vw-1.5rem))] overflow-hidden rounded-xl border border-line bg-card p-0 text-ink shadow-2xl backdrop:bg-black/55 " + (q.input ? "mb-auto mt-[12vh]" : "my-auto")}>
      <form onSubmit={(e) => { e.preventDefault(); if (!blocked) finish(value.trim()); }}>
        <div className={"h-1 " + (q.danger ? "bg-bad" : "bg-accent")} />
        <div className="max-h-[60vh] overflow-y-auto px-5 pb-1 pt-4">
          <h2 id={title} className="font-display text-[1.08rem] font-bold leading-snug tracking-[-0.01em] [overflow-wrap:anywhere]">{q.title}</h2>
          {q.text && <p id={text} className="mt-2 whitespace-pre-line text-[0.93rem] leading-relaxed text-muted [overflow-wrap:anywhere]">{q.text}</p>}
          {q.input && (
            <label className="mt-3 block text-[0.82rem] font-medium text-muted">{q.input.label}
              {q.input.long
                ? <textarea data-first rows={3} value={value} placeholder={q.input.placeholder} onChange={(e) => setValue(e.target.value)} className={field + " resize-y"}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
                : <input data-first value={value} placeholder={q.input.placeholder} onChange={(e) => setValue(e.target.value)} onFocus={(e) => e.currentTarget.select()} className={field} autoComplete="off" />}
            </label>
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 px-5 pb-4 pt-4">
          {q.no && <button type="button" data-first={q.danger && !q.input ? "" : undefined} onClick={() => finish(null)} className="rounded-md border border-line px-4 py-2 text-[0.9rem] font-semibold hover:bg-surface">{q.no}</button>}
          <button type="submit" data-first={!q.danger && !q.input ? "" : undefined} disabled={blocked}
            className={"rounded-md px-4 py-2 text-[0.9rem] font-semibold text-white disabled:opacity-50 " + (q.danger ? "bg-[#c0392b] hover:bg-[#a33024]" : "bg-brand hover:bg-brand-dark")}>
            {empty && q.input?.emptyYes ? q.input.emptyYes : q.yes}
          </button>
        </div>
      </form>
    </dialog>
  );
}
