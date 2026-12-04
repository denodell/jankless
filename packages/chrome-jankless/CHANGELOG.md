# chrome-jankless

## 0.1.0

### Minor Changes

- 89f820b: A second browser adapter, which measures in the Chrome that's installed on your machine and doesn't need Playwright.

  - `chrome-jankless` is a new package, built on `puppeteer-core`. It starts Google Chrome, or the Chrome or Chromium that `JANKLESS_CHROME_PATH` names, and with `JANKLESS_CHROME_URL` it joins a Chrome that's already running and measures in a new tab there.
  - `jankless-mcp` comes with it and measures through it by default, so `npm install -D jankless-mcp` is the whole install. `--adapter playwright-jankless` measures in Playwright's Chromium as before.
  - `npx jankless measure` takes `--adapter <package>`, and `JANKLESS_ADAPTER` names the adapter for every command. With neither, the first installed adapter is used: `playwright-jankless`, then `chrome-jankless`.
  - `jankless` exports `adapterPackages()`, `noAdapter()` and `ADAPTER_ENV`, and `loadAdapter()` takes the packages to look for.

### Patch Changes

- 1d26c33: Results that got worse now say a label "is jankier than its baseline". They used to say "is less smooth than its baseline". Scripts that match on the old text need the new wording.
- e48f136: `scroll()` now finds the element it scrolls once per page load, instead of on every read. It reads the scroller every 32ms while the page settles after a scroll, and with a role or text locator, such as `getByRole('list')`, each read searched the whole DOM in the page. That search showed up in the CPU profile: on a 3,000-row list, Playwright's role lookups took about 30ms of it, and could push the app's own scroll handler out of the list. CSS selectors were much less affected.
- Updated dependencies [50817f6]
- Updated dependencies [56a6ed4]
- Updated dependencies [89f820b]
- Updated dependencies [56a6ed4]
- Updated dependencies [baa99e7]
- Updated dependencies [1d26c33]
- Updated dependencies [1e6c390]
- Updated dependencies [401bb2a]
  - jankless@1.1.0
