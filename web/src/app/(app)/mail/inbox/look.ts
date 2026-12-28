// The look of a mail in the list, shared by the Inbox and the Mailbox. Side by side (and on a phone) a mail is three short lines; when the list has the whole
// width it is one line, as in Gmail: who, subject, the first words, the date at the end.
export const ROW = {
  box: "min-w-0 flex-1 group-data-[layout=full]/mail:xl:flex group-data-[layout=full]/mail:xl:items-center group-data-[layout=full]/mail:xl:gap-3",
  top: "flex items-baseline justify-between gap-3 group-data-[layout=full]/mail:xl:contents",
  who: "truncate text-[0.9rem] group-data-[layout=full]/mail:xl:w-44 group-data-[layout=full]/mail:xl:shrink-0 ",
  at: "shrink-0 text-[0.78rem] group-data-[layout=full]/mail:xl:order-last group-data-[layout=full]/mail:xl:w-16 group-data-[layout=full]/mail:xl:text-right ",
  subject: "min-w-0 truncate text-[0.88rem] ",
  rest: "group-data-[layout=full]/mail:xl:min-w-0 group-data-[layout=full]/mail:xl:flex-1",
};
/** The way back to the list: not needed when the list is beside the mail. */
export const BACK = "inline-flex items-center gap-1 whitespace-nowrap text-[0.85rem] font-medium text-muted hover:text-ink group-data-[layout=split]/mail:xl:hidden";
