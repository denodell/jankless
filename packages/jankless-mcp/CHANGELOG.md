# jankless-mcp

## 0.1.0

### Minor Changes

- 56a6ed4: Measure a running page with no spec file.

  - `npx jankless measure <url>` takes steps (`--click`, `--hover`, `--type`, `--press`, `--wait`) or a `--scroll`, measures them the way `jankless.measure()` and `jankless.scroll()` do, and compares the result with the last baseline recorded under the same label. Its first line says whether the page is jankier, smoother, or shows no clear change.
  - `jankless/adhoc` exports the same thing for scripts: `measureAdhoc()`, `remeasure()` and `validateRequest()`.
  - `jankless-mcp` is a new package: an MCP server with three tools for coding agents, `measure_interaction`, `compare_baseline` and `get_hot_functions`. The two that measure send a progress update as each run starts.
  - `jankless` exports `improved()`, which says whether a check got better by more than its allowance, and the functions that word a result: `formatChange()`, `formatValue()`, `describeScript()`, `describeHotFunction()` and `describeBudget()`.

- 89f820b: A second browser adapter, which measures in the Chrome that's installed on your machine and doesn't need Playwright.

  - `chrome-jankless` is a new package, built on `puppeteer-core`. It starts Google Chrome, or the Chrome or Chromium that `JANKLESS_CHROME_PATH` names, and with `JANKLESS_CHROME_URL` it joins a Chrome that's already running and measures in a new tab there.
  - `jankless-mcp` comes with it and measures through it by default, so `npm install -D jankless-mcp` is the whole install. `--adapter playwright-jankless` measures in Playwright's Chromium as before.
  - `npx jankless measure` takes `--adapter <package>`, and `JANKLESS_ADAPTER` names the adapter for every command. With neither, the first installed adapter is used: `playwright-jankless`, then `chrome-jankless`.
  - `jankless` exports `adapterPackages()`, `noAdapter()` and `ADAPTER_ENV`, and `loadAdapter()` takes the packages to look for.

- baa99e7: The engine has the command line and the ad-hoc measurements, and the MCP server no longer depends on Playwright.

  - `jankless` has the `jankless` command: `npx jankless measure <url>`, `summary` and `brief`. `npx playwright-jankless` runs the same commands, and adds `calibrate` and `init-agents`.
  - `measureAdhoc()`, `remeasure()` and `validateRequest()` are exported from `jankless/adhoc`, in place of `playwright-jankless/adhoc`.
  - Measuring a URL goes through a browser adapter, which the engine finds in the project it runs in. `playwright-jankless` is one, exported as `playwright-jankless/adapter`, and `jankless` exports the `Adapter` types and `loadAdapter()` for writing another.
  - `jankless-mcp` no longer depends on `playwright-jankless`. It measures through an installed adapter, as the command does.

### Patch Changes

- 1d26c33: Results that got worse now say a label "is jankier than its baseline". They used to say "is less smooth than its baseline". Scripts that match on the old text need the new wording.
- Updated dependencies [50817f6]
- Updated dependencies [56a6ed4]
- Updated dependencies [89f820b]
- Updated dependencies [56a6ed4]
- Updated dependencies [baa99e7]
- Updated dependencies [1d26c33]
- Updated dependencies [1e6c390]
- Updated dependencies [401bb2a]
- Updated dependencies [e48f136]
  - jankless@1.1.0
  - chrome-jankless@0.1.0
