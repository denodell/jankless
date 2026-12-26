# Measurements

This page has the test results behind Jankless's defaults, such as why it runs each check 5 times and why it only compares results from the same CPU model. You don't need it to use Jankless.

Most of the results come from the tests in `tests/detection/`. They use Playwright without any Jankless code, to find out what Chromium's own performance features report. The results are shown next to those from the spike, which is the prototype that Jankless grew from. "Local" is a developer's Mac:

| Name           | Where                | Playwright | Chrome                             | CPU                                                  |
| -------------- | -------------------- | ---------- | ---------------------------------- | ---------------------------------------------------- |
| Spike          | single-CPU sandbox   | 1.56       | 141.0.7390.37                      | 1                                                    |
| Local          | macOS, Apple Silicon | 1.63.0     | 153.0.8010.12 (Chrome for Testing) | 10 cores                                             |
| GitHub Actions | `ubuntu-latest`      | 1.63.0     | 153.0.8010.12                      | 4 vCPU, AMD EPYC 9V45, 16GB (PR #1, run 35940477326) |

All measurements are in new headless mode, with `channel: 'chromium'`, unless it says otherwise. In the tables, GHA is GitHub Actions, and rAF is `requestAnimationFrame`. LoAF is the Long Animation Frames API, which reports frames that took more than 50ms. A script that runs for about 40ms is enough for that, because rendering adds to the frame.

## Versions and sources

- Jankless needs Playwright 1.49 or later, because that's the first version with new headless mode. The [release notes](https://playwright.dev/docs/release-notes) for 1.49 say: "You can opt into the new headless mode by using `'chromium'` channel." It comes with Chromium 131, and LoAF needs Chrome 123 or later.
- Playwright 1.57 switched to Chrome for Testing builds. Its release notes say headed mode uses `chrome` and headless mode uses `chrome-headless-shell`, so the way Jankless [detects the headless mode](#headless-mode-detection) is tested on versions before and after that change.
- Playwright 1.63 includes types for `browser.startTracing`, `browser.stopTracing` and the Chrome DevTools Protocol's `Input.synthesizeScrollGesture`.

## Scroll-blocking table

This test compares the ways to detect dropped frames. A page has a scroll handler that blocks the main thread for a fixed time on each scroll, from 0ms to 70ms. The test scrolls it ten times with the mouse wheel, 150px each time and 80ms apart, without slowing the CPU. It's in `tests/detection/scroll-table.spec.ts`.

"Trace dropped" is the number of dropped frames in Chrome's trace. The other columns are how many of the ten scrolls each method reported as slow:

| Blocking | Trace dropped, spike | Trace dropped, local (median of 5; runs) | Trace dropped, GitHub Actions (median; runs) | LoAF (spike / local / GHA) | rAF timestamps late (spike / local / GHA) | `performance.now()` in rAF late (spike / local / GHA) |
| -------- | -------------------- | ---------------------------------------- | -------------------------------------------- | -------------------------- | ----------------------------------------- | ----------------------------------------------------- |
| 0ms      | 0                    | 0 (0, 0, 2, 0, 0)                        | 0 (0, 0, 0, 0, 0)                            | 0 / 0 / 0                  | 0 / 0 / 0                                 | 0 / 0 / 0                                             |
| 12ms     | 0                    | 0 (0, 7, 0, 0, 0)                        | 0 (0, 0, 0, 0, 0)                            | 0 / 0 / 0                  | 0 / 0 / 0                                 | 10 / 10 / 10                                          |
| 25ms     | 2                    | 2 (2, 2, 2, 3, 4)                        | 2 (2, 2, 2, 2, 2)                            | 0 / 0 / 0                  | 0 / 0 / 0                                 | 10 / 10 / 10                                          |
| 40ms     | 4                    | 6 (6, 4, 6, 4, 6)                        | 4 (4, 4, 4, 4, 4)                            | 10 / 10 / 10               | 10 / 10 / 10                              | 10 / 10 / 10                                          |
| 70ms     | 8                    | 9 (8, 9, 8, 9, 9)                        | 8 (8, 8, 8, 8, 8)                            | 10 / 10 / 10               | 10 / 10 / 10                              | 10 / 10 / 10                                          |

The trace is Chrome's own record of the frames it dropped, and none of the other methods match it. A handler that blocks for 25ms drops 2 frames, but LoAF and the rAF timestamps don't report anything. At 40ms, both report all ten scrolls, but only 4 to 6 frames were dropped. Calling `performance.now()` in rAF reports all ten scrolls from 12ms, when no frames were dropped at all.

On GitHub Actions, all five runs gave exactly the same counts as the spike: 0, 0, 2, 4 and 8. The local results vary more because of the Mac. Each trace was about 1.9MB on both machines, and about 1.8MB in the spike.

### Differences from the spike's method

The spike counted every dropped frame in the trace from a single run. Doing the same on the Mac with Chrome 153 gave 1 dropped frame at 0ms and 3 at 12ms, when both should be 0. There were three causes, and both the tests and Jankless now allow for them:

1. Most traces include a dropped frame about 550ms before the first input. It belongs to the blank page that Playwright opens first, as [trace-categories.md](trace-categories.md#frame-counting) explains. The tests only count frames from the first input until 150ms after the last one, and Jankless only counts frames between its own start and end marks.
2. The first wheel scroll on a page is slow, even when the page does no work. In three runs on the Mac it took 46ms, 58ms and 46ms. After one warm-up scroll, the longest frame was 18–20ms. This is why `measure()` does a warm-up run. The first click was slow on the Mac too, but not on GitHub Actions, as [Event Timing and LoAF](#event-timing-and-loaf) shows, so developers' machines need the warm-up more than CI does.
3. Each run only has 12–14 frames that update the page, so a few frames dropped by chance change its result a lot. At 12ms on the Mac, one of the five runs dropped 7 frames and the other four dropped 0. This is why the tests and Jankless both use the median of 5 runs. On GitHub Actions, all five runs gave the same result, so again it's mostly developers' machines that need it.

Chrome also has a field in the trace called `frame_reporter.affects_smoothness`. It was false for nearly all the dropped frames, including the real ones at 25ms, so Jankless doesn't use it.

### Tolerances

These are the limits that the test checks. They were set before the test first ran in CI, and that run was within them:

| Blocking      | Trace dropped, median | LoAF             | rAF timestamps late | `performance.now()` in rAF late |
| ------------- | --------------------- | ---------------- | ------------------- | ------------------------------- |
| 0ms           | at most 2             | at most 1 of 10  | 0                   | not checked                     |
| 12ms          | at most 2             | at most 1 of 10  | 0                   | at least 8 of 10                |
| 25ms          | more than 0           | at most 1 of 10  | 0                   | not checked                     |
| 40ms and 70ms | more than 0           | at least 8 of 10 | at least 8 of 10    | not checked                     |

The test also checks that the median number of dropped frames is higher at 25ms than at 0ms, higher at 70ms than at 12ms, and no lower at 70ms than at 25ms.

The LoAF column was changed later, after two things that happened in CI on 2026-09-26:

- One 12ms run had two long frames that had nothing to do with the scroll handler. The column now only counts long frames that the handler ran in, and any others are recorded as `loafOther`.
- On a busy runner, the handlers for several wheel events can run in the same frame, and four 12ms handlers plus rendering take more than 50ms. This is why the test allows one long frame at 12ms and 25ms.

## Event Timing and LoAF

| Test                            | Spike                                           | Local                                     |
| ------------------------------- | ----------------------------------------------- | ----------------------------------------- |
| 200ms rAF callback              | 1 LoAF entry                                    | 1 entry, `user-callback`, `heavyFrame`    |
| 150ms click                     | 1 entry, `BUTTON#heavy.onclick`, `onHeavyClick` | same                                      |
| LoAF for 12ms / 25ms clicks     | 0                                               | 0 (after a warm-up click)                 |
| Event Timing, 25ms click        | 24–32ms, 8ms steps                              | 24ms ×5 after warm-up, 8ms steps          |
| Nested span click target        | `span.label`                                    | `span.label`; `closest()` gives `#nested` |
| Self-removing button            | target null; invoker `BUTTON#vanish.onclick`    | same                                      |
| 60ms keydown ×3                 | 3 interactions on `input#search`                | same, ≥56ms each                          |
| Wheel scrolling in Event Timing | none                                            | none; scroll listener saw ≥10 events      |
| Idle page                       | 0 LoAF                                          | 0                                         |

Event Timing rounds to the nearest 8ms, so a 25ms handler can measure 24ms. `user-callback` and `heavyFrame` are the type and the name of the script that LoAF reported.

The first interaction on a page was slower than later ones on the Mac, but not on GitHub Actions. With a 25ms click handler, the first click on the Mac took 56ms, with a LoAF entry, and the next three took 24ms. On GitHub Actions, all four took 24ms with no LoAF entry. [Automatic mode](automatic-mode.md#limitations) doesn't do a warm-up, so on a developer's machine the first interaction in a test might measure slower than usual.

## CPU throttling

This test checks what slowing the CPU does to the results. A scroll handler does a loop of 1,500,000 iterations each time the page scrolls. The test scrolls ten times by 400px, in five runs at normal speed (1x) and five with the CPU slowed 4x. It's in `tests/detection/throttling.spec.ts`. Total blocking is the time that long frames took beyond 50ms, added up:

|                    | Long frames (min / median / max) | Total blocking ms (min / median / max) |
| ------------------ | -------------------------------- | -------------------------------------- |
| 1x, local          | 0 / 0 / 1                        | 0 / 0 / 14                             |
| 4x, local          | 10 / 10 / 10                     | 131 / 134 / 145 (±5%)                  |
| 4x, spike          | 9 / 10 / 10                      | 164 / 205 / 248 (about ±25%)           |
| 1x, GitHub Actions | 0 / 0 / 0                        | 0 / 0 / 0                              |
| 4x, GitHub Actions | 10 / 10 / 10                     | 942 / 952 / 999 (±3%)                  |

At normal speed, the page has almost no long frames, but with the CPU slowed 4x, all ten scrolls cause one. The results also show how much machines differ. The same work blocked the main thread for 952ms on GitHub Actions and 134ms on the Mac, so a baseline from one can't be used on the other.

Slowing the CPU affects a loop that does a fixed number of iterations, but not one that runs until a fixed time has passed. In this table, `busyWait(100)` loops for 100ms, and `doWork(6,000,000)` does 6,000,000 iterations. The times are the script duration that LoAF reported for a click handler:

|                            | 1x      | 4x                   |
| -------------------------- | ------- | -------------------- |
| `busyWait(100)`, local     | 100.2ms | 100.3ms (not slowed) |
| `doWork(6,000,000)`, local | 71.7ms  | 263.8ms (3.7x)       |
| `busyWait(100)`, GHA       | 100.1ms | 100.0ms (not slowed) |
| `doWork(6,000,000)`, GHA   | 150.3ms | 608.1ms (4.0x)       |

## Noise on GitHub Actions

To find out how much results vary on hosted runners, a workflow ran all the detection tests five times in one job, in run 35943204024.

Inside one job, the results hardly varied. The counts in the scroll-blocking table were the same in all five runs, and so was the number of long frames with the CPU slowed. Total blocking time with the CPU slowed varied by ±1–2%, compared with ±25–40% in the spike. The dropped frames in the [fast list scroll](#fast-scroll-through-a-long-list) varied the most, from 2 to 3 for the cheap list and from 7 to 9 for the costly one.

Different jobs varied much more, because they ran on different CPUs. The slowest runner took 1.5x as long as the fastest to do the same work, and with the CPU slowed 4x, it had 2x the total blocking time:

| Job                        | CPU                   | `doWork(6,000,000)` at 1x | Throttled scroll, total blocking (4x) |
| -------------------------- | --------------------- | ------------------------- | ------------------------------------- |
| PR #1 CI (run 35940477326) | AMD EPYC 9V45, 4 vCPU | 150ms                     | 952ms                                 |
| Noise (run 35943204024)    | not recorded          | 226ms                     | 1,891ms                               |
| PR #2 CI (run 35945190946) | AMD EPYC 9V74, 4 vCPU | 197ms                     | 1,568ms                               |
| Noise (run 35945158558)    | AMD EPYC 7763, 4 vCPU | 226ms                     | 1,902ms                               |

`ubuntu-latest` runs jobs on several kinds of hardware, and you can't choose which one you get. This led to two changes:

1. Jankless only compares results from the same CPU model. With a baseline from the fastest runner, total blocking time on the slowest one would look about 100% worse with no change to the code. Each result now includes a `machine` field with the CPU model, the number of cores and the platform, and Jankless uses it to skip a baseline from a different CPU model. [ci.md](ci.md) explains how to collect a baseline for each one. Times, such as `input.p95ToPaintMs`, depend directly on the speed of the CPU. Counts, such as `longFrames.count`, change less, but a slower CPU can still push a frame past 50ms.
2. The test for slowing the CPU was changed, because it failed on the slowest runner. The scroll handler took 60ms there even at normal speed, so all ten scrolls caused a long frame with or without slowing the CPU. The test now checks that total blocking time and the longest frame at least double.

## Refresh rate and AnimationFrame

Headless Chrome always runs at about 60 frames per second. Chrome's flags for removing the limit don't change that:

| Flag                         | Local | GitHub Actions |
| ---------------------------- | ----- | -------------- |
| None                         | 60    | 60             |
| `--disable-frame-rate-limit` | 57    | 58             |
| `--disable-gpu-vsync`        | 60    | 61             |

So Jankless can't measure a 120Hz screen directly. Instead, it predicts the result from the trace's `AnimationFrame` events, which give the duration of each main-thread frame. At 120Hz, a frame has to finish in 8.33ms, and at 60Hz it has 16.7ms. These are the durations after a warm-up scroll, with the same scroll handler as in the scroll-blocking table:

| Blocking | Machine        | Over 8.33ms | Over 16.7ms | Longest |
| -------- | -------------- | ----------- | ----------- | ------- |
| 0ms      | Local          | 17 of 31    | 3           | 17.4ms  |
| 0ms      | GitHub Actions | 10 of 31    | 0           | 16.5ms  |
| 25ms     | Local          | –           | 10          | 42.8ms  |
| 25ms     | GitHub Actions | –           | 10          | 25.2ms  |

A dash means the value wasn't recorded. Many frames took more than 8.33ms even when the page did no work, so the 120Hz prediction is reported but doesn't make a check fail or warn. None of the frames took more than 50ms, so LoAF wouldn't report any of them.

## Fast scroll through a long list

This test scrolls a virtualized list by 20,000px at 6,000px/s in a 600×600 window, using `Input.synthesizeScrollGesture`, and records a trace with screenshots. The time is how long each row takes to build, and overscan is how many extra rows are built outside the visible area. `has_missing_content` is a field in Chrome's trace that sounds like it should report blank rows. Frames that were neither presented nor dropped had nothing to update:

| Rows                       | Frames | Presented | Dropped | `has_missing_content` | Screenshots | Trace size |
| -------------------------- | ------ | --------- | ------- | --------------------- | ----------- | ---------- |
| cheap (0ms, overscan 2)    | 427    | 404       | 5       | 0                     | 204         | 21.5MB     |
| moderate (4ms, overscan 2) | 427    | 406       | 4       | 0                     | 205         | 21.3MB     |
| costly (15ms, overscan 0)  | 255    | 233       | 10      | 0                     | 205         | 13.4MB     |
| cheap, GHA                 | 423    | 404       | 3       | 0                     | 203         | 19.8MB     |
| moderate, GHA              | 427    | 407       | 2       | 0                     | 205         | 19.9MB     |
| costly, GHA                | 252    | 234       | 7       | 0                     | 205         | 12.4MB     |

- The costly list is mostly blank during this scroll, but under 4% of its frames were dropped. Dropped frames don't tell you about blank rows, so `scroll()` finds those from screenshots, as [list-detection.md](list-detection.md) describes.
- `has_missing_content` doesn't help either. In Chrome 141 it was set on about 78% of frames for all three lists, and in Chrome 153 it isn't set on any of them, even for the list that's mostly blank.
- Traces with screenshots are large, at 12–22MB for a scroll that lasts 3.3 seconds. Jankless discards each one as soon as it's been parsed.
- All the scrolls covered the full 20,000px, and the browser did them on its compositor thread, which can keep scrolling while the main thread is busy.

## Synthetic touch scrolling

The Chrome DevTools Protocol has a command that imitates a scroll, `Input.synthesizeScrollGesture`. With `gestureSourceType: 'touch'`, it does nothing on Linux, and it doesn't return an error. This table shows how far the test list moved when it was asked to scroll 2,000px, with Chrome 153. The last row is a different command, which sends individual touch events:

| Method                                                   | macOS   | Linux (`ubuntu-latest`) |
| -------------------------------------------------------- | ------- | ----------------------- |
| `synthesizeScrollGesture`, touch source, default context | 2,010px | **0px**                 |
| … with `hasTouch: true`                                  | 1,997px | **0px**                 |
| … with `hasTouch` and `isMobile`                         | 2,010px | **0px**                 |
| … with CDP `Emulation.setTouchEmulationEnabled`          | 1,994px | **0px**                 |
| `synthesizeScrollGesture`, `'default'` source            | 2,000px | 2,000px                 |
| `synthesizeScrollGesture`, mouse source                  | 2,000px | 2,000px                 |
| `Input.dispatchTouchEvent`: one 380px drag, then release | 544px   | 572px                   |

So `input: 'touch'` sends real touch events with `Input.dispatchTouchEvent`, which work on both platforms. It swipes again and again until it has covered the distance. Each swipe drags across 60% of the visible part of the list at the speed you asked for, then releases and lets the list keep moving.

This problem went unnoticed at first, because a check on the React example passed in CI with 0% blank frames when the list hadn't scrolled at all. Now, if the list doesn't move in any run, `scroll()` reports its results as unavailable.

## Headless-mode detection

Each result includes the headless mode it was measured in. Playwright doesn't say which mode is running, so Jankless works it out from what the browser reports about itself. This is what each mode reported on the Mac with Playwright 1.63.0:

| Mode           | CDP `Browser.getVersion` product | CDP user agent token           | Client hints brands                   | `executablePath()`             |
| -------------- | -------------------------------- | ------------------------------ | ------------------------------------- | ------------------------------ |
| headless shell | `HeadlessChrome/153.0.8010.12`   | `HeadlessChrome/153.0.8010.12` | HeadlessChrome, Not_A Brand, Chromium | Chrome for Testing app (wrong) |
| new headless   | `Chrome/153.0.8010.12`           | `HeadlessChrome/153.0.0.0`     | Chromium, Not_A Brand                 | Chrome for Testing app         |
| headed         | `Chrome/153.0.8010.12`           | `Chrome/153.0.0.0`             | Chromium, Not_A Brand                 | Chrome for Testing app         |

Jankless uses the first two columns, which come from the `Browser.getVersion` command of the Chrome DevTools Protocol (CDP):

1. If the product starts with `HeadlessChrome/`, it's the headless shell.
2. If not, and the user agent contains `HeadlessChrome/`, it's new headless mode.
3. If the product starts with `Chrome/` and neither of those is true, it's headed.

If the command fails or returns something else, the result says `headlessMode: 'unknown'`. When a test emulates a device, Playwright changes the user agent that the page has, but not this one, so the detection still works.

`browserType().executablePath()` doesn't help, because it returns Playwright's default browser instead of the one that's running.

The workflow in `.github/workflows/headless-matrix.yml` tests this on four versions of Playwright. In run 35940477338, all 12 combinations were detected correctly:

| Playwright | Chrome        | Headless shell product | New headless: product / CDP UA token       | Headed: product / CDP UA token     |
| ---------- | ------------- | ---------------------- | ------------------------------------------ | ---------------------------------- |
| 1.49.0     | 131.0.6778.33 | `HeadlessChrome/131…`  | `Chrome/131…` / `HeadlessChrome/131.0.0.0` | `Chrome/131…` / `Chrome/131.0.0.0` |
| 1.56.0     | 141.0.7390.37 | `HeadlessChrome/141…`  | `Chrome/141…` / `HeadlessChrome/141.0.0.0` | `Chrome/141…` / `Chrome/141.0.0.0` |
| 1.57.0     | 143.0.7499.4  | `HeadlessChrome/143…`  | `Chrome/143…` / `HeadlessChrome/143.0.0.0` | `Chrome/143…` / `Chrome/143.0.0.0` |
| 1.63.0     | 153.0.8010.12 | `HeadlessChrome/153…`  | `Chrome/153…` / `HeadlessChrome/153.0.0.0` | `Chrome/153…` / `Chrome/153.0.0.0` |

The code is in `packages/jankless/src/environment.ts`.
