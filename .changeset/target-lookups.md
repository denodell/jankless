---
'playwright-jankless': patch
'chrome-jankless': patch
---

`scroll()` now finds the element it scrolls once per page load, instead of on every read. It reads the scroller every 32ms while the page settles after a scroll, and with a role or text locator, such as `getByRole('list')`, each read searched the whole DOM in the page. That search showed up in the CPU profile: on a 3,000-row list, Playwright's role lookups took about 30ms of it, and could push the app's own scroll handler out of the list. CSS selectors were much less affected.
