# Design direction and implemented system

## Direction

Use a restrained utility interface: cool near-white surfaces, dark slate text, muted green actions, thin borders and modest rounding. The content should carry the visual weight. Notes should feel like a writing surface; Expenses and Loans should make balances, contributions and history easy to scan. Avoid decorative gradients, oversized dashboard ornament, animated numbers and unrelated accent colors.

This is the current implementation, not a redesign. `app/globals.css` still contains earlier warm-paper and serif declarations. Its later **Compact workspace and full-page writing surface** rules override the main palette and heading family. Use the effective values below; do not revive the earlier beige palette by copying the first `:root` block.

## Color palette

| Token or use                     | Implemented value                           | Role                                                |
| -------------------------------- | ------------------------------------------- | --------------------------------------------------- |
| `--paper`                        | `#f8f9fb`                                   | Workspace/header/editor chrome                      |
| `--ink`                          | `#202936`                                   | Main text and icons                                 |
| `--muted`                        | `#6c7683`                                   | Secondary text, metadata and explanations           |
| `--line`                         | `#e3e7ec`                                   | Dividers, input and card borders                    |
| `--card`                         | `#ffffff`                                   | Cards and neutral surfaces                          |
| `--green`                        | `#364e49`                                   | Primary actions, focus and active section underline |
| Selected soft surface            | `#e8eeec`                                   | Selected folder/tool choices and avatar background  |
| Pressed editor tool              | `#e1e9e6`                                   | Active formatting control                           |
| Editor tool hover                | `#e9eeec`                                   | Pointer hover where supported                       |
| Receivable foreground/background | `#365c3a` / `#edf3e8`                       | Money owed to the user                              |
| Payable foreground/background    | `#8a461d` / `#fbefe4`                       | Money the user owes                                 |
| Rejected-change link             | `#8b3022`                                   | Review action requiring attention                   |
| Add-folder dropdown action       | Mantine `teal.7` (`--mantine-color-teal-7`) | First, distinct “＋ Add folder” option              |
| Standard dialog backdrop         | `rgb(30 40 28 / 35%)`                       | De-emphasize the page beneath a modal               |

Color is secondary to labels. Retain “Owed to you”, “You owe”, status words, action names and numeric balances. Loan summary cards do not use payable/receivable semantics; do not imply that a shared-loan contribution is an expense debt.

Some older generic input/hover and diagram styles remain warmer, including `#fffdf8` inputs and `#f4f4ec` Mermaid panels. This is a known CSS consistency detail, not an additional target palette. Prefer the effective cool workspace tokens for new components.

## Typography

The page body uses `Arial, Helvetica, sans-serif`, **14px**, line height **1.65**. Controls inherit the surrounding font unless the component library sets its own styling. Current `h1`, `h2`, `h3` and header brand inherit the sans-serif family, weight **600**, with `-0.025em` letter spacing. Earlier serif declarations are overridden for these headings. The login wordmark can retain its older serif treatment.

BlockNote's Inter font stylesheet is imported, but the app's `.bn-container` rule explicitly specifies Arial/Helvetica/sans-serif. Do not document Inter as the sole active app font. Mantine controls also have library defaults; verify computed styles when changing their theme. The app does not load a new remote font through `next/font`.

| Element                               | Implemented size / treatment                                  |
| ------------------------------------- | ------------------------------------------------------------- |
| General body and inherited controls   | 14px / 1.65                                                   |
| Page `h1`                             | 52px, line height 1.15; current Loans heading uses this scale |
| `h2`                                  | 28px, line height 1.3                                         |
| Header brand                          | 22px, weight 600                                              |
| Editor title                          | 22px, weight 600, letter spacing -0.4px; 18px at ≤650px       |
| Drawer title                          | 20px                                                          |
| Note card title                       | 15px, weight 600                                              |
| Note card excerpt                     | 13px / 1.65; up to four lines                                 |
| Folder label on note card             | 11px                                                          |
| Money summary amount                  | 24px, tabular numerals                                        |
| Expense row amount                    | 16px, weight 600, tabular numerals                            |
| Expense filter / balance table        | 12px                                                          |
| Expense row metadata / summary detail | 11–12px                                                       |
| Mantine Select input                  | 13px                                                          |
| Loan card title / amount              | 1.2rem (19.2px at the default 16px root)                      |
| Loan estimate explanation             | 0.85rem (13.6px at the default root) / 1.6                    |
| Loan table                            | 0.88rem (14.08px at the default root)                         |
| Editor choice labels                  | 13px                                                          |
| Code / Mermaid source                 | Monospace; inspect the relevant code/source selector          |

The root font size is not changed to 14px: `rem` values use the browser's root size, not the body's 14px. Financial values should preserve tabular numerals where the current component uses them. Format INR with `en-IN` grouping and two decimal places.

The editor's explicit font-size choices are **12, 14, 16, 18, 20, 24, 28, 32px**. Formatting choices belong to note content and should not change the application typography.

## Layout and spacing

| Area                  | Implemented geometry                                                                                |
| --------------------- | --------------------------------------------------------------------------------------------------- |
| Workspace header      | Sticky, 64px high, thin bottom border                                                               |
| Section switch        | Text buttons, 20px gap, 2px active underline                                                        |
| Navigation drawer     | `min(300px, 85vw)` wide; full dynamic viewport height; 20px vertical / 16px horizontal padding      |
| Notes filters         | Max 1440px; 20px 24px 4px padding; 12px gap                                                         |
| Notes grid            | Max 1440px; `repeat(auto-fill, minmax(250px, 1fr))`; 14px gap                                       |
| Note card             | 12px radius; minimum 190px button height; 18px content padding and 50px reserved for footer actions |
| Floating add          | 56×56px; 24px from right/bottom plus safe-area inset; 24px icon                                     |
| Writing surface       | Max 1050px; 28px 32px 60px padding; min editor height `calc(100dvh - 245px)`                        |
| Editor header         | Sticky, min 64px; 10px 20px padding; 8px gap                                                        |
| Original/Summary tabs | Sticky below editor header; content alignment based on a 1000px measure                             |
| Financial sections    | Up to 1200px wide; existing shared `.expenses` layout also wraps Loans                              |
| Money card            | 10px radius; 12px 16px padding; amount and label align in two columns                               |
| Loan card grid        | Auto-fit columns of at least 260px; 16px gap; 20px card padding                                     |
| Loan summary grid     | Auto-fit columns of at least 200px                                                                  |
| Loan actions          | Wrapping flex row; 12px gap; 12px top / 20px bottom margin                                          |
| Loan form modal       | `min(620px, calc(100vw - 32px))`                                                                    |
| Loan form             | 16px field gap; 6px label/control gap                                                               |
| Loan tables           | 12px cell padding; thin row borders; horizontal scrolling inside wrapper                            |

Use the existing 4/6/8/10/12/16/20/24/32px spacing vocabulary. New components should reuse nearby dimensions instead of introducing a second spacing system. Keep long explanations and financial tables readable without allowing the whole page to overflow.

## Components and states

| Component                  | Design and behavior contract                                                                                                                    |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `ActionIcon` / `TrashIcon` | Inline SVG, normally 20×20, stroke 1.8 for action icons; decorative SVGs are hidden from assistive technology; parent buttons carry labels      |
| `Dropdown`                 | Mantine Select; explicit accessible name; no deselection; check icon on right; popup remains inside the current portal/modal context            |
| Dropdown action            | Optional first action is rendered in teal with weight 600; executing it opens creation UI without changing the selected filter                  |
| `Modal`                    | Native modal dialog; heading and close button; focus restoration; Escape/backdrop dismissal delegates to caller; saving forms can block closing |
| `InputDialog`              | Naming/selecting small values; trims required text; validates before close; retains errors; restores focus                                      |
| `ConfirmDialog`            | Destructive/sign-out confirmation; Cancel receives initial focus; optional explicit checkbox; async failures remain visible                     |
| `AppLauncher`              | Existing shared AJ app switcher; do not build a competing app directory                                                                         |
| Note card                  | Title, excerpt, folder footer, move and delete actions; no extra metadata clutter                                                               |
| Expense row                | Person/reason/date and direction, prominent remaining amount, repayment progress/history in detail view                                         |
| Money card                 | Readable label, numeric total, secondary detail; money color semantics only where applicable                                                    |
| Loan table                 | Labeled columns for month, rate, contributions and principal/interest; preserve horizontal scrolling on small screens                           |
| Notice / status            | Errors and rejected changes remain actionable; routine sync state uses a screen-reader status region; sync button indicates busy state          |
| Editor toolbar             | Fixed bottom bar, horizontally scrollable; 36×38px tools; selected background; 12px-radius tool popups                                          |

Generic buttons have a minimum height of 40px, 6px radius and 9px 12px padding. Some compact editor tools and balance-table controls intentionally use smaller existing dimensions; do not reduce hit targets further. Inputs use a 1px border, 6px generic radius, and 9px padding; the Notes search/Select controls are 40px high with 8px radius. Mantine popups use a 10px radius and a subtle shadow.

## Responsive, motion and accessibility direction

- The main breakpoint is **650px**. At and below it, Notes filters use 16px side padding, editor heading padding is 8px, editor title is 18px, summarize text hides while the labeled button remains, and writing-surface padding is 24px 20px 60px.
- Financial filters wrap; charts collapse from two columns to one. Loan cards/totals use auto-fit grids. Table wrappers scroll horizontally; the document itself must not.
- Keep the bottom toolbar usable above the virtual keyboard. Existing editor code tracks `visualViewport`; preserve safe-area padding.
- Drawer motion lasts 160ms. Sync hover rotation lasts 180ms; active sync rotates over 800ms. Respect `prefers-reduced-motion`; do not require animation to communicate state.
- Visible focus uses a 2px green outline with 3px offset. Keep explicit control labels, status/alert roles, selected/current states, modal focus containment and focus return.
- Horizontal section swipes require at least 70px movement and horizontal distance at least twice vertical distance. Ignore multi-touch, editor screens, settings, Loans, controls, dialogs and tables so scrolling and editing remain usable.

## Validation for future design changes

Inspect actual Notes list/editor, Expenses list/detail/form and Loans list/detail/form screens. Check 390px, 768px and 1440px widths; also retain the Notes checks at 320px and short viewport heights. Verify long names, large INR values, empty states, loading/saving/errors, keyboard navigation, reduced motion and offline/rejected-change states. Prefer the existing browser suites over screenshots alone.
