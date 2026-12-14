# Backup copies of the Google Sheets: implementation plan

> **Update, 9 December 2026.** The client asked for the backup to be built from the app's own data, in one Google Sheet that the app keeps up to date. That is built:
> `tools/sync/sheets_backup.py` writes 24 tabs (stock, purchases, sales, money, Tally, orders, leads, quotations, needs review) into one Sheet, as the last step of
> the sync workflow (every 3 hours; tabs whose data did not change are skipped; progress in `sheets_backup_targets` / `sheets_write_log`). The Sheet is shared only with
> the sync's service account until the client says who may open it. The dated copies of the original sheets described below are a separate, optional second layer.
> The "related fix" at the end (always re-read the IMPORTRANGE sheets) is done: scheduled runs now re-read every sheet.

Prepared 3 December 2026. Nothing in this plan is built yet. The original sheets are never changed, moved or renamed.

## What gets backed up

| Sheet | Owner | Last edited |
|---|---|---|
| Sambhav Pipes Email Tracker | sambhavpipes@gmail.com | 3 Dec |
| STOCK IMS Admin (WB1) | admin@sambhavpipes.com | 3 Dec |
| STOCK SPF & RS (WB2) | admin@sambhavpipes.com | 3 Dec |
| Sai - Payment Better | admin@sambhavpipes.com | 3 Dec |
| Spf - Payment Better | admin@sambhavpipes.com | 3 Dec |
| Form Response Sheet | admin@sambhavpipes.com | 3 Dec |
| Indiamart Enquiries V2 FINAL | arya@sambhavpipes.com | 3 Dec |
| DISPATCH 26-27 | sambhavpipes@gmail.com | 7 Nov |
| Dispatch FMS | admin@sambhavpipes.com | 6 Nov |
| Document Tracker | admin@sambhavpipes.com | 27 Oct |
| Budgeting & Cost Cutting | admin@sambhavpipes.com | 7 Oct |
| LOCAL GADI (Responses) | unknown: we have no access | unknown |

LOCAL GADI was marked "not required" at the 29 October meeting. It stays out unless the client says otherwise.

One full set is about 4 MB.

## Folder layout

```
Sambhav Sheet Backups/
  2026-12-04/        one Google Sheet copy of every sheet
    values/          the same sheets as Excel files, figures only
  2026-12-05/
  ...
  Monthly/2026-12/   the first backup of each month, kept for good
```

- Daily folders are kept for 14 days, then moved to the Drive bin. Monthly folders are never removed.
- About 100 MB in the first year.

## Two kinds of copy, and why

- **Google Sheet copy:** same tabs, layout and formulas. This is the one to open and work from if an original is damaged.
- **Excel file (figures only):** keeps the numbers even if a formula in the copy stops working.

Sai Payment Better, Spf Payment Better and Document Tracker pull data from the Form Response Sheet with `IMPORTRANGE`. In a plain copy those formulas still point at the **original**, so the copy would lose that data if the original were lost. The figures-only file covers this. In the Google Sheet copy, the imported cells are also replaced with their values.

## How it runs

Recommended: a small Google Apps Script in the client's own account (`admin@sambhavpipes.com`), on a daily timer.

- No extra cost and no new passwords or keys held by us.
- The copies belong to the client.
- It writes a short log in the backup folder and emails an address of their choice if a copy fails.

Other choices, not recommended:

| Option | Drawback |
|---|---|
| Run it from our daily GitHub job | The sync's service account cannot own files in an ordinary Drive folder: needs a Shared Drive (a Workspace plan that has them) or a stored Google login |
| One-time copy by hand | No repeat; the backup goes out of date |

## Steps

1. Client confirms the choices below.
2. Create the folder and give the running account view access to every sheet.
3. Write the script; run it once on one sheet and compare the copy with the original (tab count, row count, a few totals).
4. Check whether copying a form-fed sheet also creates a copy of its Google Form. If it does, back that sheet up as figures only.
5. Run all sheets; check every copy the same way.
6. Switch on the daily timer; check the next two mornings' runs.
7. Do one practice restore, and write down how to do it.

## Needed from the client

1. Which account owns the backup folder (recommended: `admin@sambhavpipes.com`).
2. View access for that account to the Email Tracker, DISPATCH 26-27 and Indiamart sheets, if it does not have it.
3. Someone signed in to that account for about 10 minutes to approve the script.
4. How often and how long: daily with 14 days + monthly, or different.
5. Who may open the backup folder (it holds payment and client data).
6. Whether LOCAL GADI should be included (needs access).
7. An email address for failure alerts.

## A related fix to the app's sheet sync

The daily sync skips a sheet whose "last modified" time has not changed. Data arriving through `IMPORTRANGE` does not change that time, so Document Tracker can stay out of date in the app (the full re-read on 3 December found 130 rows the daily run had skipped). Fix: always re-read the three sheets that import data. Small change in `tools/sync/sheets_sync.py`.
