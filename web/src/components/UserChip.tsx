import { LogOut } from "lucide-react";
import { currentStaff } from "@/lib/auth";
import { NotSignedIn } from "@/lib/db";
import { signOut } from "@/app/login/actions";

const ROLE: Record<string, string> = { owner: "Owner", admin: "Administrator", approver: "Approver", accounts: "Accounts", sales: "Sales", office: "Office", viewer: "View only", partner_rs: "Partner" };

/** `stacked`: the version for the phone menu (name always shown, a "Sign out" label). */
export async function UserChip({ stacked = false }: { stacked?: boolean } = {}) {
  let me = null;
  try {
    me = await currentStaff();
  } catch (e) {
    if (!(e instanceof NotSignedIn)) throw e; // keep Next's own signals; signed-out is handled by the gate
  }
  if (!me) return null;
  const initials = me.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div className="flex items-center gap-3">
      <div className={stacked ? "min-w-0 flex-1 leading-tight" : "hidden text-right leading-tight lg:block"}>
        <p className={"text-[0.9rem] font-semibold" + (stacked ? " truncate" : "")}>{me.full_name}</p>
        <p className={"text-[0.75rem] " + (stacked ? "text-steel-muted" : "text-muted")}>{ROLE[me.role] ?? me.role}</p>
      </div>
      <span className="grid h-9 w-9 place-items-center rounded-full bg-brand text-sm font-semibold text-white">{initials}</span>
      <form action={signOut}>
        <button title="Sign out" aria-label="Sign out" className={stacked ? "flex items-center gap-2 rounded-lg border border-white/20 px-3 py-2 text-[0.85rem] font-medium text-steel-ink hover:bg-white/10" : "rounded-lg p-2 text-muted hover:bg-surface hover:text-ink"}><LogOut className="h-[1.1rem] w-[1.1rem]" />{stacked && "Sign out"}</button>
      </form>
    </div>
  );
}
