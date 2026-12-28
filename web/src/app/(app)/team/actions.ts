"use server";

import { revalidatePath } from "next/cache";
import { isAdmin } from "@/lib/access";
import { currentStaff } from "@/lib/auth";
import { call, userMessage } from "@/lib/db";
import { authAdmin } from "@/lib/supabaseAdmin";
import { teamList, type Area } from "@/lib/team";
import { toEmail } from "@/lib/userId";

// Adding and changing staff, and their logins. Every function checks that the person asking is the owner or an administrator, and the
// database checks again before it changes anything.

export type PersonInput = { id: string | null; fullName: string; role: string; active: boolean; sections: string[] | null; areas: Area[]; userId: string; password: string };
export type Result = { ok: true; id?: string; note?: string } | { ok: false; error: string; id?: string };

const UUID = /^[0-9a-f-]{36}$/i;
const NOT_ALLOWED: Result = { ok: false, error: "Only the owner or an administrator can manage staff." };
const NO_KEY = "Logins cannot be managed on this server: the sign-in service key is not set.";
const BLOCK = "876000h"; // a hundred years: the account cannot sign in or renew its session

const allowed = async () => isAdmin(await currentStaff().catch(() => null));
const badPassword = (p: string) => (p.length < 8 || p.length > 72 ? "The password needs at least 8 characters." : null);
const link = (staffId: string, userId: string | null, action: string) => call(`select public.team_link_login($1::uuid, $2::uuid, $3)`, [staffId, userId, action]);

export async function savePerson(input: PersonInput): Promise<Result> {
  if (!(await allowed())) return NOT_ALLOWED;
  if (input.id !== null && !UUID.test(input.id)) return { ok: false, error: "No such person" };
  const typed = String(input.userId ?? "").trim();
  const email = typed ? toEmail(typed) : null;
  if (typed && !email) return { ok: false, error: "Type an email address, or a user ID of 3 to 32 letters, numbers, dots or dashes." };
  const password = String(input.password ?? "");
  const admin = authAdmin();
  if (password) {
    if (!email) return { ok: false, error: "Type the email or user ID that goes with the password." };
    const bad = badPassword(password);
    if (bad) return { ok: false, error: bad };
    if (!admin) return { ok: false, error: NO_KEY };
  }

  let id: string;
  let before;
  try {
    before = input.id ? (await teamList()).find((p) => p.id === input.id) : undefined;
    const [row] = await call<{ id: string }>(`select public.team_save($1::uuid, $2::jsonb) as id`, [input.id, JSON.stringify({
      full_name: input.fullName, role: input.role, email, active: input.active !== false, sections: input.sections, areas: input.areas,
    })]);
    id = row.id;
  } catch (e) {
    return { ok: false, error: userMessage(e) };
  }
  revalidatePath("/team", "layout");

  // switching a person off or on also blocks or unblocks their sign-in
  if (before?.auth_user_id && before.active !== (input.active !== false)) {
    const on = input.active !== false;
    const r = admin ? await admin.updateUserById(before.auth_user_id, { ban_duration: on ? "none" : BLOCK }) : null;
    if (r && !r.error) await link(id, null, on ? "login_on" : "login_off").catch(() => {});
    else if (!on) return { ok: true, id, note: "Saved. The app now shows this person nothing; their sign-in itself could not be blocked." };
    else return { ok: false, id, error: "Saved, but the sign-in could not be unblocked. Try setting a new password." };
  }

  if (password && !before?.auth_user_id) {
    const made = await admin!.createUser({ email: email!, password, email_confirm: true });
    if (made.error || !made.data.user) {
      const taken = /already|exists|registered/i.test(made.error?.message ?? "");
      return { ok: false, id, error: `The person is saved, but no login was made: ${taken ? "that email or user ID already has an account." : (made.error?.message ?? "the sign-in service refused it.")}` };
    }
    try {
      await link(id, made.data.user.id, "login_created");
    } catch (e) {
      await admin!.deleteUser(made.data.user.id);
      return { ok: false, id, error: `The person is saved, but no login was made: ${userMessage(e)}` };
    }
    revalidatePath("/team", "layout");
    return { ok: true, id, note: "Saved, and the login is ready. Give them the user ID and password." };
  }
  return { ok: true, id, note: "Saved." };
}

export async function setPassword(staffId: string, password: string): Promise<Result> {
  if (!(await allowed())) return NOT_ALLOWED;
  const bad = badPassword(String(password ?? ""));
  if (bad) return { ok: false, error: bad };
  const admin = authAdmin();
  if (!admin) return { ok: false, error: NO_KEY };
  const person = (await teamList()).find((p) => p.id === staffId);
  if (!person?.auth_user_id) return { ok: false, error: "This person has no login." };
  const r = await admin.updateUserById(person.auth_user_id, { password });
  if (r.error) return { ok: false, error: r.error.message };
  await link(staffId, null, "password_reset").catch(() => {});
  return { ok: true, note: "The new password is set." };
}

export async function removeLogin(staffId: string): Promise<Result> {
  const me = await currentStaff().catch(() => null);
  if (!me || !isAdmin(me)) return NOT_ALLOWED;
  if (me.id === staffId) return { ok: false, error: "You cannot remove your own login." };
  const admin = authAdmin();
  if (!admin) return { ok: false, error: NO_KEY };
  const person = (await teamList()).find((p) => p.id === staffId);
  if (!person?.auth_user_id) return { ok: false, error: "This person has no login." };
  const r = await admin.deleteUser(person.auth_user_id);
  if (r.error) return { ok: false, error: r.error.message };
  await link(staffId, null, "login_removed").catch(() => {});
  revalidatePath("/team", "layout");
  return { ok: true, note: "The login is removed. The person and their history stay." };
}
