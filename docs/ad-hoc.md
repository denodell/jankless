# Measure without a test

`jankless.measure()` and `jankless.scroll()` run inside a Playwright test. While you're working on a page, it's often quicker to measure it directly. You give Jankless the URL and the steps to do there, such as clicking a button. It opens the page in Chromium, measures those steps the same way a test would, and compares the result with a baseline, which is an earlier result saved for the same check. You can do that from the command line, from a coding agent through the MCP server, or from a script.

To measure a page, you install one of these two packages, such as with `npm install -D playwright-jankless`. Each one is an adapter, which opens the browser and does the steps, and it comes with `jankless`, which does the measuring:

- `playwright-jankless` opens Playwright's Chromium, as your tests do. `npx playwright install chromium` installs that browser if you don't have it yet.
- `chrome-jankless` opens the Google Chrome that's installed on your machine, and doesn't need Playwright. It can also join a Chrome that's already running, so you can measure a page while you're signed in to it. Its [README](../packages/chrome-jankless/README.md) explains how.

If both are installed, the command line and your scripts use `playwright-jankless`. You can choose the other one with `--adapter chrome-jankless`, or by setting `JANKLESS_ADAPTER=chrome-jankless`. The two adapters share the same baselines but run different browsers, so it's best to use the same one before and after a change. If the baseline came from a different browser version, the result includes a note about it.

The page has to be running already, on a dev server or a preview build. A production build gives the most useful results. Jankless slows the CPU 4x, and at that speed a development build is often busy for the whole interaction, so the extra work from a change doesn't show up in the results. The README's [limitations](../README.md#limitations) have an example.

## Measure from the command line

```bash
npx jankless measure http://localhost:5173/products --click "#filters"
```

```
"click #filters on /products": baseline recorded. Measure it again after a change to compare.
  input-to-paint (p95) 96ms, slowest: click on button#filters
  long frames 1 (the longest 89.8ms)

Scripts in the long frames:
  1. onFilterClick in filters.js (BUTTON#filters.onclick): ran 80.9ms, 37.8ms of it blocking, during click on button#filters

Measured in quick mode, CPU slowed 4x, the median of 5 runs.
```

Input-to-paint is the time from an input, such as this click, until the browser next updates the screen. The p95 is the 95th percentile, so if there are several inputs, it's close to the slowest one. A long frame is one that took more than 50ms. The time past 50ms is blocking time, and each script in the frame gets a share of it, based on how long the script ran. The README lists [everything that's measured](../README.md#results).

The first time you run the command, it records a baseline. After a change, you run the same command again, and it compares the new result with that baseline. The first line of the output says whether the page got smoother or jankier:

- `is jankier than its baseline` means at least one measurement got worse by more than the allowed increase, which is 15% unless you set `--max-increase`.
- `is smoother than its baseline` means at least one improved by more than that, and none got worse by more than that.
- `no clear change from its baseline` means they all moved by less than that. A difference that small can be noise, so it isn't reported as better or worse.

Each time, Jankless does the steps once as a warm-up and then 5 more times, with the CPU slowed 4x and the page loaded again before each run. The result is the median of those 5 runs. `measure()` works the same way in a test.

### Steps

The steps are measured in the order you give them:

| Flag                 | Step                                                                               |
| -------------------- | ---------------------------------------------------------------------------------- |
| `--click <selector>` | Clicks an element.                                                                 |
| `--hover <selector>` | Moves the mouse over an element.                                                   |
| `--type <text>`      | Types into the focused element, one key every 100ms, so each key is measured.      |
| `--press <key>`      | Presses a key, such as `Enter` or `ArrowDown`.                                     |
| `--wait <ms>`        | Pauses for this many milliseconds, such as for an animation the next step needs.   |
| `--steps <json>`     | The same steps as JSON, which also lets a `type` step name the element to type in. |

This example searches on a page that shows the results without loading a new page:

```bash
npx jankless measure http://localhost:5173/search \
  --click "#search" --type "trail shoes" --press Enter
```

CSS selectors work with both adapters. Other kinds of selector depend on the adapter: `playwright-jankless` takes any [Playwright selector](https://playwright.dev/docs/other-locators), such as `text=Save`, and `chrome-jankless` takes Puppeteer's, such as `::-p-text(Save)`.

`--setup` takes steps as JSON. They run after each page load, before the measurement starts, and `--steps` uses the same format. If you want to measure something inside a dialog or a tab, you can open it there, so that opening it isn't counted:

```bash
npx jankless measure http://localhost:5173/board \
  --setup '[{"action":"click","selector":"#open-settings"}]' \
  --click "#sort-by-date"
```

### Scroll

`--scroll` measures a scroll instead of steps. Its selector is the element that scrolls, or `html` for the page itself:

```bash
npx jankless measure http://localhost:5173/feed --scroll "#feed" --speed fast --mode full
```

`--distance`, `--speed`, `--input` and `--direction` work as they do in [`scroll()`](../README.md#scroll-a-list). `--mode full` also measures dropped frames, and blank rows in a list. `--input touch` also makes the page touch-enabled, which you'd have to set up yourself in a test.

### Options

| Option                | Default   | Description                                                                                   |
| --------------------- | --------- | --------------------------------------------------------------------------------------------- |
| `--label <name>`      | see below | Names the baseline.                                                                           |
| `--baseline <use>`    | `compare` | `record` replaces the baseline with this result. `off` measures without comparing.            |
| `--mode <mode>`       | `quick`   | `full` adds dropped frames and a CPU profile.                                                 |
| `--runs <n>`          | `5`       | Measured runs.                                                                                |
| `--cpu <n>`           | `4`       | How many times slower the CPU runs. `1` disables it.                                          |
| `--max-increase <n>`  | `0.15`    | Allowed increase over the baseline.                                                           |
| `--budget <json>`     | none      | Fixed limits, such as `'{"maxLongFrames":0}'`. Going over one always exits with code 1.       |
| `--enforce <enforce>` | `warn`    | `fail` exits with code 1 when the page got worse.                                             |
| `--dir <folder>`      | see below | Where baselines and results are saved.                                                        |
| `--headed`            | off       | Shows the browser window.                                                                     |
| `--adapter <package>` | see above | The browser adapter to use: `playwright-jankless` or `chrome-jankless`.                       |
| `--json`              | off       | Prints the verdict and the whole result as JSON, in the same format a test's result file has. |

### Labels and baselines

Each baseline is saved under a label. Without `--label`, the label is built from the steps and the URL's path and query, such as `click #filters on /products`, so the same command always compares with its own baseline. The port isn't part of the label, so a dev server that starts on a different port still uses the same baseline. If you change `--mode` or `--cpu`, the results have their own baseline.

These baselines are only for working on a change on your machine, so they aren't committed to the repository. You record one before you change the code, and it's saved with the results in `node_modules/.cache/jankless/adhoc`. Dev servers don't watch that folder, so writing to it doesn't reload the page being measured. In a project with no `node_modules`, the files go in the system's temporary folder instead.

Once you're happy with a change and want to compare the next one with it, `--baseline record` replaces the baseline.

The baselines your tests record are separate. If a check should run on every pull request, it belongs in a test, with [`toBeSmooth()`](../README.md#measure-an-interaction).

### Use pnpm

pnpm only links the commands of packages you install directly. If you installed `playwright-jankless` with pnpm and `npx jankless` isn't found, `npx playwright-jankless measure` is the same command. Installing `jankless` as well also fixes it.

## Use it from a coding agent

`jankless-mcp` is an [MCP](https://modelcontextprotocol.io) server that gives a coding agent the same measurements as tools, so the agent can check its own change before you review it. Its [README](../packages/jankless-mcp/README.md) covers the setup. It comes with `chrome-jankless`, so it measures in your installed Chrome. If you want an agent's results to compare with the ones you get from `playwright-jankless` on the command line, you can start the server with `--adapter playwright-jankless`, with that package installed too. These are its tools:

| Tool                  | What it does                                                                                                                                                                                                                         |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `measure_interaction` | Measures the steps or the scroll on a URL, as `measure` does, and returns the label.                                                                                                                                                 |
| `compare_baseline`    | Measures a label again, exactly as it was last measured, and compares it with the baseline. With `record`, it replaces the baseline.                                                                                                 |
| `get_hot_functions`   | Lists the functions that used the most CPU in a label's last result, with their files, lines and callers, and the scripts that ran in its long frames. The functions need a result from full mode. A result keeps the top 5 of each. |

The agent calls `measure_interaction` before it changes anything, makes the change, and then calls `compare_baseline` with the label. Each tool returns a few lines of text, with the verdict first, and the same results as structured content. Full traces aren't included, because one would fill the agent's context.

The agent can also give `compare_baseline` or `get_hot_functions` the label of a check from your test suite, or the title of its test. They then return what the last test run found, from the result files in `test-results`. The server can't run the test again itself, so its reply says which test to run.

Measurements run one at a time, because two browsers measuring at once would take CPU time from each other. A measurement can take a minute or more in full mode, so the server sends a progress update as each run starts, to clients that ask for them. If a client resets its timeout on each update, it won't time out before the measurement finishes.

## Call it from code

You can run the same measurements from a script with the functions in `jankless/adhoc`. They find the installed adapter themselves:

```ts
import { measureAdhoc, remeasure } from 'jankless/adhoc';

const first = await measureAdhoc({
  url: 'http://localhost:5173/products',
  steps: [{ action: 'click', selector: '#filters' }],
  label: 'open filters',
});
console.log(first.verdict); // 'baseline-recorded'

// …after a change
const again = await remeasure('open filters');
console.log(again.verdict); // 'worse', 'better' or 'no-clear-change'
console.log(again.text);
```

`measureAdhoc()` returns the verdict, the text shown above, and the [result](../README.md#results) with its comparison. `validateRequest()` takes the same request and throws an error if there's a mistake in it, without opening a browser.

## Limits

- Steps are clicks, hovers, typing, key presses and waits. Anything else, such as a drag, a file upload or signing in through another site, needs a Playwright test.
- Each measurement opens a new browser with no cookies or storage, unless `chrome-jankless` joins a Chrome that's already running. In a new browser, a page behind a sign-in needs `setup` steps that sign in, or a Playwright test.
- The steps you're measuring can't load another page, because the measurement is lost when they do. That's true of `measure()` too.
- Replays, the videos that a test attaches to its report, aren't recorded, because there's no report to attach them to.
