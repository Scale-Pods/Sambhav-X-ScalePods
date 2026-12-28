// Questions and notices in the app's own window (components/AskBox.tsx), in place of the browser's confirm(), prompt() and alert().

export type AskInput = { label: string; value?: string; placeholder?: string; long?: boolean; /** the button's words while the box is empty; without it an empty box cannot be sent */ emptyYes?: string };
export type Question = { title: string; text?: string; yes: string; no?: string; danger?: boolean; input?: AskInput };
/** null: closed without an answer. Otherwise what was typed ("" when nothing was asked for). */
export type Answer = string | null;

type Show = (q: Question, done: (a: Answer) => void) => void;
let show: Show | null = null;
/** The window on the page takes the questions. */
export const listen = (s: Show) => { show = s; return () => { if (show === s) show = null; }; };
const put = (q: Question) => new Promise<Answer>((done) => (show ? show(q, done) : done(null)));

/** "Remove PO 12? Its sizes go too." becomes the heading "Remove PO 12?" with the rest under it. */
export function split(question: string): { title: string; text?: string } {
  const m = /^([\s\S]*?\?)\s+([\s\S]+)$/.exec(question.trim());
  return m ? { title: m[1], text: m[2] } : { title: question.trim() };
}

/** A yes or no question. `yes` is what the button says: name the action ("Remove", "Archive"). */
export const askYes = async (question: string, yes: string, danger = false): Promise<boolean> => (await put({ ...split(question), yes, no: "Cancel", danger })) !== null;
/** Asks for a few words. null when the person closes it. */
export const askText = (title: string, yes: string, input: AskInput, text?: string): Promise<Answer> => put({ title, text, yes, no: "Cancel", input });
/** Something the person has to read. */
export const tell = async (title: string, text?: string): Promise<void> => { await put({ title, text, yes: "OK" }); };
