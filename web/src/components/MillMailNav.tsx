import { notices } from "@/lib/notifications";
import { NotificationBell } from "./NotificationBell";

/** The bell in the top bar: mill mails waiting for approval, and what arrived mail has marked. */
export async function MillMailBell() {
  return <NotificationBell initial={await notices()} />;
}
