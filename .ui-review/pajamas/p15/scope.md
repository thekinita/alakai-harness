# P15 Web acceptance scope

The candidate starts from P14 technical Web acceptance at `19df726e89c59e6a3a458421a8caec9da4bdcaf4`. ALK-79 is Done. ALK-95 remains In Review for the owner's product acceptance. The owner authorized P15 to run while ALK-95 is open. ALK-80 and ALK-96 track this acceptance round. [ALK-79](https://linear.app/kinita/issue/ALK-79) · [ALK-95](https://linear.app/kinita/issue/ALK-95) · [ALK-80](https://linear.app/kinita/issue/ALK-80) · [ALK-96](https://linear.app/kinita/issue/ALK-96)

## Reference criteria

- Action surface starts below the global header, rounds the top-left corner, and meets the right and bottom viewport edges. Sidebar brand shares the header row. Workspace navigation starts below it, and Collapse stays at the bottom.
- The resident New chat has the official mark and Hawaiian phrase above mode, scope, and composer. Use the longest phrase at a constrained width to read wrapping and the gap below its last line. The decorative canvas belongs behind the content.
- The combined Model and effort control uses one chevron and one popup. Permission has an independent control on the left. Compare with real catalog levels, actual attachment state, and pending and failure behavior.
- Desktop-width search centers in the global header and opens grouped results. At mobile width, use the modal and keep the avatar destinations accessible. Header contributions move to the avatar menu at narrow widths and preserve access, state and order.
- The right panel retains its panel, collapse, full-screen and focus behavior. Settings remains a page. Check narrow and long content, including scroll, focus, touch and themes.

The written criteria and image captions were read in ALK-80 and sections 3–4 of the design specification. The Cloud HTTP proxy returned 403 for the attached image host during the first attempt. [Design specification](https://linear.app/kinita/document/tz-migraciya-vsego-ui-alaka%CA%BBi-na-pajamas-ffdbd242a3f8)

## Method

The repository uses pnpm 11.28.5, with Node >=24.9. The run uses Node 24.22.3 and Chromium 156.0.8078.79 with Playwright 1.61.1. The built Web E2E scaffold creates temporary profiles, workspaces, sessions and transports. No account secrets or owner data are used. Every Chromium command uses one Vitest worker and local keyless replay. Explicit light and dark are exercised against the opposite emulated system scheme, with system preference exercised against both schemes. Each of those four cases runs in EN and RU at 1440 and 390 CSS px.

Contrast derives from computed foreground and background colors in the rendered page, including ancestor backgrounds and the alpha-composited action surface. Font attribution comes from Chromium CDP. Reflow at 320 CSS px and native Chromium tab zoom are measured separately. Captures include only the synthetic application content.
