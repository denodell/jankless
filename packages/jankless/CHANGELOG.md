# jankless

## 1.1.0

### Minor Changes

- 50817f6: The GitHub Action can now go around a Playwright step you already have: `denodell/jankless/setup@v1` before it fetches main's baselines and sets up the run, and `denodell/jankless/report@v1` after it writes the summary, comments on the pull request and, on main, publishes the baselines. The all-in-one Action still works as before, and now runs the suite once on scheduled runs instead of twice. Its `snapshot-dir` input is no longer used. Recording through the Action now needs playwright-jankless 1.1 or later.

  `JANKLESS_RECORD_BASELINES=1` makes each check compare with its baseline, then record the result as the new one, next to the test and in `baselineDir`, so CI can publish that folder as main's baselines without `--update-snapshots`. In the summary, a re-recorded baseline no longer says it was re-recorded by `--update-snapshots`, since this setting re-records it too.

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

- 56a6ed4: Work that an input starts later is now measured as that input's work.

  - A long frame that starts within a second after an input, an interaction's paint or a scroll event is an interaction frame. A debounced handler, a `setTimeout` and a fetch that renders when it returns used to be classified as background work and left out, so a click that did 200ms of work in a timer was reported as smooth.
  - `measure()` and `scroll()` keep collecting until half a second after the action's last input, so each run can take up to half a second longer.
  - Results can change for tests whose interactions start work in a timer or a promise: `longFrames` may go up. Baselines recorded before this version may need recording again, and automatic mode's history catches up over its next runs on main.
  - `jankless`'s collector snapshot has a new `inputs` field: when each pointer press and key happened.

- baa99e7: The engine has the command line and the ad-hoc measurements, and the MCP server no longer depends on Playwright.

  - `jankless` has the `jankless` command: `npx jankless measure <url>`, `summary` and `brief`. `npx playwright-jankless` runs the same commands, and adds `calibrate` and `init-agents`.
  - `measureAdhoc()`, `remeasure()` and `validateRequest()` are exported from `jankless/adhoc`, in place of `playwright-jankless/adhoc`.
  - Measuring a URL goes through a browser adapter, which the engine finds in the project it runs in. `playwright-jankless` is one, exported as `playwright-jankless/adapter`, and `jankless` exports the `Adapter` types and `loadAdapter()` for writing another.
  - `jankless-mcp` no longer depends on `playwright-jankless`. It measures through an installed adapter, as the command does.

- 1e6c390: playwright-smoothness is now playwright-jankless, and smoothness-core is now jankless. To move over, install `playwright-jankless` in place of `playwright-smoothness`, then:

  - import from `playwright-jankless`, and use `playwright-jankless/reporter` and `npx playwright-jankless`
  - use `withJankless()` in place of `withSmoothness()`
  - use the `jankless` fixture (`jankless.measure()`, `jankless.scroll()`) in place of `smoothness`
  - set `janklessOptions` (typed with `JanklessTestOptions`) in place of `smoothnessOptions`
  - use the `JanklessResult`, `JanklessOptions`, `JanklessMode`, `JanklessFixtures` and `Jankless` types in place of their `Smoothness` names
  - set `JANKLESS_MODE`, `JANKLESS_BASELINE_DIR`, `JANKLESS_RECORD_BASELINES`, `JANKLESS_RECORD` and `JANKLESS_CALIBRATE` in place of their `SMOOTHNESS_` names
  - use the GitHub Action as `denodell/jankless@v1`, or its `setup` and `report` steps
  - look for `jankless-` annotations, results in `test-results/jankless`, baselines in `<spec>-snapshots/jankless`, the `jankless-baselines` artifact, and the automatic-mode history in `node_modules/.cache/playwright-jankless/history`

  The old names no longer work. Baselines and histories recorded by playwright-smoothness aren't read, so each check records a new baseline on its first run, and `npx playwright-jankless init-agents` adds the skill under its new name. `toBeSmooth()` keeps its name.

### Patch Changes

- 1d26c33: Results that got worse now say a label "is jankier than its baseline". They used to say "is less smooth than its baseline". Scripts that match on the old text need the new wording.
- 401bb2a: When some of a scroll's screenshots can't be decoded, the result now says how many, so it's clear blank frames were judged from the rest.

## 1.0.0

The first release: the measuring engine behind [`playwright-smoothness`](https://github.com/denodell/playwright-smoothness#readme), released with it at the same version.

- `measure()` and `measureScroll()` run the measurements described in playwright-smoothness's README, through two interfaces an adapter implements: `PageDriver` for the page and `ElementTarget` for the element to scroll.
- `preparePage()` installs the in-page collector before the first navigation.
- `evaluate()` compares a result with its baseline, given a `BaselineTarget` that says where the runner keeps baselines, and `formatMessage()` explains what changed. `checkBudget()` checks fixed limits, and `formatBrief()` writes a fix brief for a coding agent.
- The result format (`schemaVersion: 1`) and the baseline and history files are the same ones playwright-smoothness writes.
