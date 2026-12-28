// Which mail addresses are our own: the firm's domains and the addresses of ours that are on Gmail. Plain code, used by the server and by the mail window.
export const OUR_DOMAINS = ["sambhavpipes.com", "scalepods.co", "scalepods.tech"];
export const OUR_ADDRESSES = ["sambhavpipes@gmail.com", "saisteelengg@gmail.com", "operations.spf@gmail.com"];
export const isOurs = (address: string | null | undefined) => {
  const a = (address ?? "").trim().toLowerCase();
  return OUR_ADDRESSES.includes(a) || OUR_DOMAINS.includes(a.split("@")[1] ?? "");
};
/** The addresses in a To or Cc box. */
export const addressesIn = (s: string) => s.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) ?? [];
