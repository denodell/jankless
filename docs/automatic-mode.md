# Automatic mode

Automatic mode measures every Playwright test you already have that opens a page. You set it up in one file, which your tests then import `test` from:

```ts
// tests/fixtures.ts
import { test as base } from '@playwright/test';
import { withJankless } from 'playwright-jankless';

export const test = withJankless(base, { auto: true });
export { expect } from '@playwright/test';
```

If you already have a fixtures file, you only need to add `withJankless`. If your tests import `test` straight from `@playwright/test`, you change that import to this file. Your tests can then use `jankless` and `janklessOptions` too, for their own `measure()` and `scroll()` calls.

## The measurements

Each test that opens a page is measured once, for its whole run, with no warm-up and no reloads. A script in the page sends what it records to Playwright as it happens, so the results are kept when the test navigates or closes the page. Pages a test opens itself with `browser.newPage()` or `browser.newContext()` are measured too.

- `auto.interactions` lists each click, tap or key press in order, with its element and its input-to-paint time, such as `click on button#checkout: 180ms`. Input-to-paint is the time until the browser next updates the screen. In the same result, `input.byTarget` summarizes them for each element.
- Long frames, which took more than 50ms, are listed with the scripts responsible, as in `measure()`. Only frames caused by an interaction are included, along with work that starts up to a second after it, in a timer or after a fetch. Frames from page loads and background timers are left out.
- The result is written to `test-results/jankless/<test>/auto.json` and attached as `jankless: auto`, so the [reporter](../README.md#reporter) includes it.

A test that doesn't open a page, such as an API test, has no result. Automatic mode still starts the browser and creates a browser context for it, which took 10 to 40ms per test when we measured it. If a file only has tests like that, you can import `test` from `@playwright/test` in it instead, to avoid the extra time.

CPU throttling is disabled by default in automatic mode, with `cpuThrottling: 1`, because slowing every test 4x would slow the whole suite and could break its timeouts. If the suite has time for it, `withJankless(base, { auto: true, cpuThrottling: 4 })` enables it.

## Rolling history from main

Each test is compared with the median of its last 10 passing runs on the main branch. The comparison starts once there are at least 3 of those runs, and until then the result says "building history". You can change those numbers with the `history` and `minHistory` options. They go next to `auto: true`, and so do `record` and `historyDir`, which are described below.

- Runs are recorded in CI on the `main` or `master` branch, on GitHub Actions, Azure Pipelines and CircleCI, and on the default branch in GitLab CI. For other CI systems, `record: true` or `JANKLESS_RECORD=1` records a run, and `record: false` disables recording. Pull requests compare with main's history but don't add to it.
- A run is only recorded if the test itself passed.
- There's a separate history for each test, project, platform, CPU model and CPU throttling setting, like `measure()` baselines. Hosted runners differ in speed, as [measurements.md](measurements.md#noise-on-github-actions) shows, so runs from different CPU models can't be compared.

### Where the history is saved

The history files are saved in `historyDir`. If you don't set it, they go in your `baselineDir`, which is the folder for [baselines from CI](ci.md). If you haven't set that either, they go in `node_modules/.cache/playwright-jankless/history`. In a monorepo, that's the nearest `node_modules` to your Playwright config, which can be the one at the root.

The files are rewritten while other tests are running. Dev servers don't watch `node_modules`, so the default folder is safe. If the files are anywhere else in your project, a dev server might reload your pages in the middle of a test each time one changes. To avoid that, you add the folder to the files your dev server ignores, such as Vite's `server.watch.ignored`. This applies to a `historyDir` or `baselineDir` you choose, and to projects with no `node_modules`, such as those using Yarn Plug'n'Play. Those projects get a `jankless-history` folder next to the config, and the result includes a note about it.

### When a run warns

A warning shows up in the results, but it doesn't fail the test unless you set `enforce: 'fail'`. Each measurement in a run is checked against the history, and it only gets a warning if both of these are true:

- It's worse than the history's median by more than `maxIncrease`, which is 15% by default, and by more than a small fixed amount called a floor. [Results](../README.md#results) lists the floors.
- It's also worse than the worst run in the history, by more than the floor.

The second rule is there because a single run of a test varies a lot, and some tests vary more than others. If a measurement is worse than the median but no worse than the test's other recent runs, it passes with the reason "within this test's recent runs on main".

To test the two rules, the [Mermaid live editor](https://github.com/mermaid-js/mermaid-live-editor)'s 43 measured tests were run 20 times on unchanged code on a Mac, and then with a 60ms delay added to the editor's code, so that each edit in it took longer:

| Rule            | Warnings on unchanged code   | Tests that caught the 60ms delay |
| --------------- | ---------------------------- | -------------------------------- |
| Only the median | 39 of 731 comparisons (5.3%) | 7 of the 7 it affects            |
| Both rules      | 9 of 731 (1.2%)              | 6 of 7                           |

With both rules, one test missed the delay, because its slower results were still within that test's normal variation. Some warnings are still wrong: when the tests were run again hours later, with the whole machine slower, 2 or 3 tests that hadn't changed got a warning. With only the first rule, 5 tests did. So it's worth running a test again before you act on a single warning. [`calibrate`](../README.md#choose-maxincrease) shows which tests vary most on your machine.

### Changed spec files

When you edit a spec file, the history starts again for every test in it, because the tests might now do different things. That includes the tests you didn't edit, because Jankless only checks whether the file as a whole has changed. If you edit a spec file in a pull request, its tests aren't compared in that pull request, and they're compared again once it's merged and main has 3 new runs. The result includes a note about it, and each test gets a `jankless-baseline-reset` annotation. Changes to other files, such as helpers and fixtures, don't affect the history.

## Keep the history in CI

CI starts each job with an empty folder, so the history has to be saved after one run and downloaded before the next. The [GitHub Action](ci.md#the-github-action-around-your-test-step) does that for you, along with the baselines.

Without the Action, you can upload the history folder as an artifact on main and download it at the start of each run. These steps go after `npm ci`, because `npm ci` deletes `node_modules`. `workflow` is the file name of the workflow they're in:

```yaml
- uses: dawidd6/action-download-artifact@v6
  continue-on-error: true # the first run has no history yet
  with:
    workflow: jankless.yml
    branch: main
    name: jankless-history
    path: node_modules/.cache/playwright-jankless/history

- run: npx playwright test # records on main, compares on pull requests

- name: 'Main: keep the history'
  if: github.ref == 'refs/heads/main'
  uses: actions/upload-artifact@v4
  with:
    name: jankless-history
    path: node_modules/.cache/playwright-jankless/history
    retention-days: 90
```

If a test fails on main, GitHub skips that last step, so none of that run is added to the history. To keep the results from the tests that passed, you can change its condition to `if: always() && github.ref == 'refs/heads/main'`.

## Limitations

- An input followed right away by a navigation isn't measured. The browser only reports an input once it has painted the next frame, and a test that clicks and then immediately calls `page.goto()` leaves the page before that happens. When the next page starts loading within 250ms of an input that wasn't measured, the result says "The last input before a navigation (pointerdown on …) wasn't measured".
- With no warm-up, the first interaction in a test can measure slower than it really is. On a Mac it took about twice as long as later ones. That didn't happen on GitHub's runners, as [measurements.md](measurements.md#event-timing-and-loaf) records, so it shouldn't affect a history recorded in CI.
- It only uses quick mode, so it doesn't measure dropped frames or blank rows. For those, you can call `measure()` or `scroll()` in [full mode](mode-detection.md).
- The [README's limitations](../README.md#limitations) apply too. It only measures in Chromium, and interactions that took less than 16ms aren't listed, because the browser doesn't report them.
