"use server";

import { redirect } from "next/navigation";
import { supabaseServer } from "@/lib/supabase";
import { toEmail } from "@/lib/userId";

export type LoginState = { error?: string };

export async function signIn(_prev: LoginState, form: FormData): Promise<LoginState> {
  const typed = String(form.get("email") ?? "").trim();
  const email = toEmail(typed) ?? typed;
  const password = String(form.get("password") ?? "");
  if (!email || !password) return { error: "Enter your email or user ID, and your password." };
  const supabase = await supabaseServer();
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) return { error: "That sign-in and password do not match." };
  redirect("/");
}

export async function signOut() {
  const supabase = await supabaseServer();
  await supabase.auth.signOut({ scope: "local" }); // this browser only: the default ends every session of the account, on every device
  redirect("/login");
}
