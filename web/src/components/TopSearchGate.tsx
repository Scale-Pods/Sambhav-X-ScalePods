import { has } from "@/lib/access";
import { canSeeBusiness, currentStaff } from "@/lib/auth";
import { TopSearch } from "./TopSearch";
import { THINK_HARDER_KEY } from "@/lib/ask/models";

/** The top search bar with AI mode, once we know who is signed in. */
export async function TopSearchGate() {
  const me = await currentStaff().catch(() => null);
  return <TopSearch admin={canSeeBusiness(me?.role)} ai={has(me, "assistant")} stock={has(me, "stock")} thinkKey={THINK_HARDER_KEY} />;
}
