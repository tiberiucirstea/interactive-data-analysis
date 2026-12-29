# User interface

> Status: **M3** — all the screens are built. The sketches show the plan from M1, completed with the later decisions.
> Based on the workflows in `docs/requirements.md`. Owner: Raluca.

The sketches show what is on each screen and where, not the final look. All values are examples.

## 1. Screens

| Screen | Who | Workflow |
|---|---|---|
| Login | Guest | — |
| Dataset catalogue | Analyst, admin | UW-1 |
| Explore | Analyst, admin | UW-1, UW-2, UW-3 |
| My analyses | Analyst, admin | UW-2 |
| Dataset management | Admin | UW-4 |

After login, the user arrives at the catalogue. The **Admin** link is shown only to admins;
the server also checks the role on every request.

## 2. Login

```
┌────────────────────────────────────────────────────────────────────┐
│ Interactive Data Analysis                                          │
├────────────────────────────────────────────────────────────────────┤
│                                                                    │
│ Email     [ ana@example.com            ]                           │
│ Password  [ ••••••••                   ]                           │
│                                                                    │
│           [ Log in ]                                               │
│                                                                    │
│ Wrong email or password.                    <- only after an error │
└────────────────────────────────────────────────────────────────────┘
```

There is no sign-up screen: accounts are created by the seed script.

## 3. Dataset catalogue

```
┌────────────────────────────────────────────────────────────────────┐
│ Interactive Data Analysis         Datasets   My analyses   Log out │
├────────────────────────────────────────────────────────────────────┤
│ Datasets                                                           │
│                                                                    │
│ Online shop sales 2024-2025                               [ Open ] │
│ 100,000 sales from 8 cities                                        │
└────────────────────────────────────────────────────────────────────┘
```

Analysts see only `ready` datasets (AC-1.1).

## 4. Explore

```
┌────────────────────────────────────────────────────────────────────┐
│ Interactive Data Analysis         Datasets   My analyses   Log out │
├────────────────────────────────────────────────────────────────────┤
│ Online shop sales 2024-2025                     Currency [ RON v ] │
│                                                                    │
│ From [ 2025-01-01 ]  To [ 2025-05-07 ]                             │
│ Category [ All v ]  Product [ All v ]  City [ All v ]              │
├────────────────────────────────────────────────────────────────────┤
│ Sales                        Sort by [ Date v ] [ Newest first v ] │
│                                                                    │
│ Date        Product     Category     City         Qty    Amount    │
│ 2025-05-07  Desk lamp   Home         Timișoara      2       220    │
│ 2025-05-06  Jacket      Clothing     București      1       320    │
│ ...                                                                │
│                                                                    │
│ [ Previous ]      Page 1 of 700                           [ Next ] │
├────────────────────────────────────────────────────────────────────┤
│ Chart                                                              │
│ Show [ Total amount v ]  by [ Month v ]  Draw as [ Bars v ]        │
│                                                                    │
│ Jan  ██████████                                                    │
│ Feb  ███████                                                       │
│ Mar  █████████████                                                 │
│                                                                    │
│ [ Save analysis ]                  [ Export CSV ]  [ Export JSON ] │
├────────────────────────────────────────────────────────────────────┤
│ Weeks with similar sales                                           │
│ [ Run on main thread ]   [ Run in Web Worker ]                     │
│ Progress  ████████░░░░  65%                                        │
│ Result: list of similar weeks, computation time                    │
└────────────────────────────────────────────────────────────────────┘
```

- The filters control both the sales table and the chart (AC-2.2).
- Under the chart, the same result is also shown as a small table (AC-2.3).
- Months are shown in date order; the other groups from the largest value to the smallest.
- Only months can be drawn as a line, because a line shows a change in time. A month without sales
  leaves a gap in the line, and the value of a month is shown while the mouse is over its point.
  The other groups are always drawn as bars.
- If there are more than 20 products (or categories, or cities), the chart draws only the 20 largest
  values and a message says so. The table shows all of them.
- **Save analysis** asks for a name and saves the filters, the chart settings and the currency (AC-2.4). The
  form stays open until the server accepts the name; then a message links to My analyses.
- **Export** downloads the chart result, not the list of sales (AC-3.1): all the values of the table, in the
  currency that is shown. The JSON file also has the filters and the exchange rate.
- **Currency** changes all the amounts on the screen. The page shows the rate and its date.
- If the exchange rate is unavailable, amounts stay in RON and a message is shown (AC-3.3).
- **Weeks with similar sales** is the heavy computation of the WRK package. The two buttons run the
  same computation, so that the difference in responsiveness is visible. The worker also shows its
  progress and a **Cancel** button, and the table of measurements shows which version each run used.

## 5. My analyses

```
┌────────────────────────────────────────────────────────────────────┐
│ Interactive Data Analysis         Datasets   My analyses   Log out │
├────────────────────────────────────────────────────────────────────┤
│ My analyses                                                        │
│                                                                    │
│ Sales in Cluj by month            [ Open ]  [ Rename ]  [ Delete ] │
│ Books, spring 2025                [ Open ]  [ Rename ]  [ Delete ] │
└────────────────────────────────────────────────────────────────────┘
```

**Open** goes to the Explore screen with the saved settings. Users see only their own analyses (AC-2.5).

- The settings go into the address of the Explore screen, with the names it already reads: the saved
  filters (`from`, `to`, `categoryId`, `productId`, `city`), then `indicator`, `groupBy`, `chartType` and
  `currency`, for example
  `/datasets/1?from=2025-01-01&city=Cluj-Napoca&indicator=count&groupBy=month&chartType=line&currency=RON`.
- **Rename** shows a field with the current name in the same row. The field stays open until the
  server accepts the new name, so a name the user already has is refused with a message.
- **Delete** asks for a confirmation in the row first, because a deleted analysis cannot be restored.
- While the server works on a change, all buttons are disabled. The list is loaded again after each
  change, and also when the analysis no longer exists (for example, it was deleted in another tab).
- The list shows the first 100 analyses in name order. If the user has more, the page says so.

## 6. Dataset management (admin)

```
┌────────────────────────────────────────────────────────────────────┐
│ Interactive Data Analysis Datasets   My analyses   Admin   Log out │
├────────────────────────────────────────────────────────────────────┤
│ Manage datasets                                                    │
│                                                                    │
│ Name [                 ]  Description [            ]  [ Create ]   │
├────────────────────────────────────────────────────────────────────┤
│ Name                           Status        Action                │
│ Online shop sales 2024-2025    ready         [ Archive ]           │
│ Demo dataset                   draft         [ Start import ]      │
│ Broken dataset                 failed        [ Retry ]             │
│ Old sales                      archived      [ Restore ]           │
└────────────────────────────────────────────────────────────────────┘
```

Each dataset shows only the action allowed in its current state (`docs/requirements.md`, section 5).
While a dataset is `importing`, no action is available.

- After each action a message says how it ended: the dataset was created, its new status, or how many
  sales the import saved. A failed import shows the reason from the server, for example the line of
  the file that is wrong.
- While the server works on an action, all buttons are disabled, so an import cannot be started twice.
- The list is loaded again after each change. It is also loaded again when the server refuses an
  action because the dataset changed in the meantime (for example, another admin archived it).

## 7. Common states

Every screen that loads data has the following states:

| State | What the user sees |
|---|---|
| Loading | "Loading..." in place of the data |
| Empty | A message such as "No sales match these filters." |
| Error | A short message and a **Try again** button |
| Session expired | The login screen |

## 8. Phone and desktop

- **Desktop:** filters on one or two rows, as in the sketches.
- **Phone:** filters and sections are stacked in one column; wide tables and charts scroll sideways
  inside their own area.

## 9. Look

All the styles are in `client/src/styles.css`, as plain CSS, without a library. The colors are defined once, at the
beginning of the file, and the charts use the same ones.

- **Keyboard:** the element that has the focus always has a visible outline.
- **Numbers** are aligned to the right, so they are easy to compare.
