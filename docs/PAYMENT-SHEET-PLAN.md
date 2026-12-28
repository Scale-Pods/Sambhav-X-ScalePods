# Payment sheets in the app: plan (29 December 2026)

## What the client's sheets do today
- Two sheets, `Spf - Payment Better` and `Sai - Payment Better`, each with the tabs Summary, Reminders (Market S), M Pur (who we owe), M Sale (who owes us), Brokerage, Exp and Gpay.
- An invoice reaches the log through the Google form; the team then copies it onto M Sale or M Pur by hand, types the money RECEIVED or ADVANCE, and the PENDING AMT works itself out.
- When an invoice is paid the row is **deleted**. Nothing in the sheet says who paid, how much or when. (The app kept every change since 21 October, so about 500 of them can be shown again.)
- The colour of PENDING AMT is set by hand: red is mostly Blocked, green is the rest, white is new.

## What gets built
1. **Sheet view of payments** (`/payments/sheet`): the same tabs, columns, widths and colours. "Live" can be typed into; "Exact Google Sheet" is the coloured copy (administrators).
2. **By hand**: TYPE, PERSON, PO, DAYS, CHECK, BUY, FOR, BROKER, TDS, REMARK and the colour are changed in the cell. RECEIVED and ADVANCE take money with its date. Every change keeps who and when.
3. **Pending and Done**: an invoice whose pending amount reaches zero leaves Pending and stands under Done with the date and the person. So does one the team deletes from the sheet. "Put back" returns it.
4. **By itself**:
   - rows typed in the Google Sheet, every 3 hours, as now;
   - invoices entered on the form that never reached the pending list are offered: "Add to pending" or "Already paid";
   - payment advices from customers and the bank's transfer mails are read, matched to invoices, and offered with one button. Money is never booked from a mail without a person pressing it: anybody can send a mail.

## Rules
- Nothing is written into the client's Google Sheets.
- When a cell was changed in the app and the sheet is changed afterwards, the later change counts.
- Money marked in the app is not taken off twice when the sheet records the same money.

## Order of work
Database, copy of the colours, sheet view, Pending/Done on Debtors, Creditors and Expenses, mail reading, tests on a rolled-back copy, then the live site after approval.
