# Phone view: implementation plan

Prepared 9 December 2026. "Phone" means a screen about 360-430 px wide; tablets (about 768 px) come along for free.

## What I found

| # | Finding | Effect on a phone |
|---|---|---|
| 1 | Below 1024 px the left menu is hidden and nothing replaces it | No way to move between Stock, Orders, Payments, Mail, Tally, Sheets. The most serious gap |
| 2 | The top bar tries to fit logo, search, view switch, bell, theme and sign-out in one row | The search box is squeezed to a few letters |
| 3 | Text boxes use a font under 16 px | iPhones zoom the whole page when you tap one |
| 4 | Tables: the Payments lists already turn into cards; the other tables only wrap | Many-column tables become unreadable narrow strips |
| 5 | Big headings, number tiles and page padding are sized for desktop | Wasted space and awkward wrapping |
| 6 | Pop-ups (column filter menu, search results, notes) are placed for a wide screen | Can run off the edge of the screen |
| 7 | Small tap targets (icon buttons, table links, pager arrows) | Hard to hit with a thumb |

Not a problem: the app already has no sideways scrolling, the Sheet view already shows cards on phones, the Digital Brain chat has its own chat drawer, and the mail inbox has "Back to the list".

## What I will do

**Step 1 - Phone menu and top bar (everyone sees this first)**
- A menu button at the left of the top bar opens a slide-in menu with the same sections as the desktop menu, plus Privacy / Terms / About. It closes when you pick a page, tap outside, or press Back/Esc.
- Top bar on a phone: menu button, logo, view switch, bell on the first row; the search box on its own full-width row below. Theme switch and your name with Sign out move into the slide-in menu.

**Step 2 - Phone-friendly basics for every page**
- Text boxes at 16 px on phones (no more zoom-on-tap).
- Smaller headings, number tiles and padding on phones; bigger tap areas for icon buttons and pager arrows.
- Pop-ups kept inside the screen; tooltips ("i" notes) open on tap.

**Step 3 - Tables become cards on phones, everywhere**
- One shared rule: on a phone, a plain table with a single header row turns into a stack of cards (first column as the card title, the other columns as "label: value" lines). Tables that are really grids (heat map, stock sheet grid, summary matrix) stay as they are.
- Payments lists, Sheet view and the Orders / Plates / Tally / Mail lists all get the same look.

**Step 4 - Screen-by-screen check** (about 57 screens)
- Check each at 390 px wide and at 768 px, light and dark; an automatic check flags any screen wider than the phone.
- Fix what is left, starting with the screens most likely used on a phone: Overview, Plates and plate detail, Physical count, Orders and dispatch, Payments, Mail, RTGS form, Documents, Digital Brain.

## What I need from you

- To check the signed-in screens I need your own sign-in in the browser pane (I never type your password). I'll ask for it at step 4.
- Which screens do people actually use on phones? I'll check those first and most carefully.

## Not included

- No separate phone app, no offline mode, no changes to what any screen shows.
- Taking a photo of a document: removed from Documents on 9 December as asked (the "Choose files" button on most phones still offers the camera or gallery).

## What was done (9 December)

Checked on the real signed-in app at 390 px (phone) and 768 px (tablet), then at 1024 and 1280 px to make sure desktop is unchanged. All 57 screens were run through the same check (page wider than the screen, tables not converted, cut-off text, tiny tap targets).

- Menu: a slide-in drawer on phones and tablets (closes on choosing a page, Esc or tapping outside); theme switch and sign-out live in it.
- Top bar: menu, logo, view switch and mail bell on the first row, search on its own row on phones. On tablets the labels on the view switch and the user's name are dropped so the bar fits.
- Tables with four or more columns become cards on phones; smaller tables are tightened. Filtering and sorting for the cards sits under a "Filter and sort" fold.
- Pop-ups (column filters, period, grades, thickness) open as bottom sheets on phones.
- Inputs are 16 px on phones and tablets, so the phone no longer zooms in when a box is tapped.
- Tap targets: buttons, drop-downs and the little "i" help buttons have a bigger touch area on phones.
- "Where the stock sits" (the grade by thickness heat map has about 40 columns) shows as its table on phones and tablets, and scrolls inside its card on desktop; before, it made the whole page wider.
- Tally status panel no longer runs off the right edge.
- Found by the production build, fixed: the menu needs a loading boundary around it.

Still not done: testing on real phones (only emulated screens were used) and a pass in light mode.
