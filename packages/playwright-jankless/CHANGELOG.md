# playwright-jankless

## 1.1.0

### Minor Changes

- 50817f6: The GitHub Action can now go around a Playwright step you already have: `denodell/jankless/setup@v1` before it fetches main's baselines and sets up the run, and `denodell/jankless/report@v1` after it writes the summary, comments on the pull request and, on main, publishes the baselines. The all-in-one Action still works as before, and now runs the suite once on scheduled runs instead of twice. Its `snapshot-dir` input is no longer used. Recording through the Action now needs playwright-jankless 1.1 or later.

  `JANKLESS_RECORD_BASELINES=1` makes each check compare with its baseline, then record the result as the new one, next to the test and in `baselineDir`, so CI can publish that folder as main's baselines without `--update-snapshots`. In the summary, a re-recorded baseline no longer says it was re-recorded by `--update-snapshots`, since this setting re-records it too.

- 56a6ed4: Measure a running page with no spec file.

  - `npx jankless measure <url>` takes steps (`--click`, `--hover`, `--type`, `--press`, `--wait`) or a `--scroll`, measures them the way `jankless.measure()` and `jankless.scroll()` do, and compares the result with the last baseline recorded under the same label. Its first line says whether the page is jankier, smoother, or shows no clear change.
  - `jankless/adhoc` exports the same thing for scripts: `measureAdhoc()`, `remeasure()` and `validateRequest()`.
  - `jankless-mcp` is a new package: an MCP server with three tools for coding agents, `measure_interaction`, `compare_baseline` and `get_hot_functions`. The two that measure send a progress update as each run starts.
  - `jankless` exports `improved()`, which says whether a check got better by more than its allowance, and the functions that word a result: `formatChange()`, `formatValue()`, `describeScript()`, `describeHotFunction()` and `describeBudget()`.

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

## 1.0.0

The first release. The public API and the JSON result format (`schemaVersion: 1`) follow semantic versioning from here. The public API is the `smoothness` fixture with `measure()` and `scroll()`, `smoothnessOptions`, `toBeSmooth()` and its budgets, `withSmoothness()`, the reporter, the `calibrate`, `summary`, `brief` and `init-agents` commands, and the GitHub Action. The measuring engine is published separately as [`smoothness-core`](https://github.com/denodell/playwright-smoothness/tree/main/packages/smoothness-core), which this package depends on at the same version.

### Measuring

- `smoothness.measure(label, action)` measures input-to-paint time with Event Timing, and long frames with the Long Animation Frames API, naming the scripts that ran in them. It slows the CPU 4x, makes a warm-up run, and reports the median of 5 reloaded runs. Frames from page loads and background timers are left out. Each script lists the interactions it blocked, which names the right element even behind a framework's event dispatcher.
- Full mode (`mode: 'full'`, the default on scheduled CI runs) also traces each run. It adds on-time and dropped frames from Chrome's frame reporter and the hottest functions from V8's sampling profiler, mapped back through source maps when the build is minified. With `refreshRate: 120` it adds a 120Hz prediction that's reported but never gated.
- `smoothness.scroll(locator, options)` scrolls a list by mouse wheel, touch or arrow keys, in either direction, at a named or numeric speed, to a pixel distance or to the end of the list (at most 20,000px). In full mode it counts blank frames from the trace's screenshots, with `list.background` and `list.placeholders` to say what counts as blank. Blank frames are only gated on a virtualized list, which is detected while scrolling (`list.virtualized`). Every run starts from the same place, with the browser's scroll restoration turned off while it runs, and the result notes any run that didn't.
- `withSmoothness(base, { auto: true })` in a fixtures file measures every test that opens a page, once, across navigations, without changing the tests. Each test is compared with the median of its recent passing runs on the main branch, and editing a spec file starts its history again.
- Pages a test opens itself are measured too: automatic mode follows every context a test creates with `browser.newPage()` or `browser.newContext()`, `measure()` takes a `page` option, and `scroll()` measures the page its locator is on.
- Elements are named without the ids frameworks generate on each load, such as React's `:r0:`. A control whose only id is generated is named by its text, such as `button:has-text("Filter")`, and scripts are grouped across runs the same way.

### Comparing

- `toBeSmooth()` compares a result with its stored baseline. Baselines are keyed by label, test, project, platform, mode, refresh rate, CPU throttling and CPU model, and `baselineDir` (or the `SMOOTHNESS_BASELINE_DIR` environment variable) reads the main branch's baselines in CI. A check gets worse when it grows past `maxIncrease` (15% by default) and a small floor, so rounding can't fail it. By default it warns, with an annotation and a GitHub Actions `::warning`, and `enforce: 'fail'` fails the test instead. Failure messages start with what got worse and the scripts responsible.
- `toBeSmooth({ budget })` adds fixed limits that are checked on every run, including the first: `maxInputToPaintMs`, `maxLongFrames`, `minOnTimePercent` and `maxBlankFramePercent`. A missed budget fails the test whatever `enforce` says, and so does a budget that couldn't be checked.
- A measurement that couldn't be taken is `null`, and its reason is listed in `unavailable`. An interaction too quick for Event Timing to report (under 16ms) passes, shown as `under 16ms`.

### Reporting and fixing

- `playwright-smoothness/reporter` writes a Markdown summary for pull requests, and adds it to the GitHub Actions job summary. Baselines re-recorded with `--update-snapshots` are counted as re-recorded, with what changed against the old one. `npx playwright-smoothness summary` writes the same summary from a run's result files, for runs without the reporter.
- When a full-mode `measure()` or `scroll()` check gets worse, a WebM replay of one run is attached to the test (`replay: 'on-regression' | 'on' | 'off'`). It plays at a quarter of real speed, and shows the frame rate at each moment beside a chart of it across the run. Each freeze is marked as a band on the chart and tagged with its length while it plays, such as `Frozen 180ms`. On lists, frames where the list is blank are outlined and tagged.
- A check that gets worse or misses its budget writes a fix brief next to its result (`<result>.fix.md`) and attaches it to the test: what got worse, the interactions, scripts and functions behind it with file and line, and the commands to check a fix on the same machine. `npx playwright-smoothness brief` collects a run's briefs into one document for a coding agent.
- `npx playwright-smoothness init-agents` adds a skill that teaches coding agents to fix what the checks find, in `.claude/skills/` and `.agents/skills/` with a pointer in `AGENTS.md`. The skill also ships in the package under `skills/playwright-smoothness/`, where TanStack Intent and skills-npm find it.
- `npx playwright-smoothness calibrate` runs the suite several times on unchanged code and suggests a `maxIncrease` for each check.

### CI

- The GitHub Action, `denodell/playwright-smoothness@v1`, runs the whole setup in one step. Pull requests compare with baselines published from the default branch and get the summary as one comment that each push updates, with the fix briefs folded underneath. Pushes to the default branch record and publish baselines, and automatic mode's history. Scheduled runs use full mode.
