import "server-only";
import { q } from "./db";

// The staff list for the Staff and access page. The database gives it to the owner and administrators only.

export type Area = { state: string; city: string | null };
export type Person = {
  id: string; full_name: string; role: string; email: string | null; active: boolean; sections: string[] | null;
  auth_user_id: string | null; last_in: string | null; areas: Area[]; assigned: number;
};

export function teamList(): Promise<Person[]> {
  return q<Person>(`select id, full_name, role, email, active, sections, auth_user_id, areas, assigned,
                           to_char(last_sign_in_at at time zone 'Asia/Kolkata', 'DD Mon YY, HH24:MI') as last_in
                      from public.team_list()`);
}

export type Place = { state: string; city: string | null; n: number };

/** Every state and town in the Market list, with how many companies each has. */
export function marketPlaces(): Promise<Place[]> {
  return q<Place>(`select state, city, count(*)::int as n from public.market_companies group by state, city order by state, count(*) desc, city`);
}
