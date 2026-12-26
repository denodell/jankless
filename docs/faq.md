# Before you adopt Jankless

These are the questions teams usually ask before they add performance checks to their Playwright tests. The figures come from this project's own measurements and CI. If you don't use Playwright, you can still [measure a page without a test](ad-hoc.md).

## Time added to a suite

Checks only run where you add them, and you can choose how long each one takes.

| Check, measured on a Mac                              | Time       |
| ----------------------------------------------------- | ---------- |
| A plain click, for comparison                         | 0.1s       |
| `measure()` on a click: a warm-up and 5 runs          | 3.9s       |
| `measure()` on a click, `runs: 1`                     | 0.7s       |
| `measure()` on a click in full mode, 5 runs           | 4.2s       |
| `scroll()` 20,000px at `'fast'`: a warm-up and 5 runs | 26s        |
| Automatic mode with `withJankless`, per test          | about 0.1s |

Checks use quick mode unless the table says otherwise. [Full mode](mode-detection.md) also measures dropped frames and blank rows, and records a CPU profile. By default, only scheduled CI runs use it.

Your times will depend on your machine. A check does your action once as a warm-up and then once for each run, and it reloads the page each time, so slow pages take longer. You can make a check quicker with fewer `runs`, or a faster or shorter scroll. Automatic mode only measures each test as it runs, with no reruns and without slowing the CPU, so it adds very little.

A common setup is automatic mode on every test, with a few `measure()` and `scroll()` checks for the interactions you care about most.

## Noisy CI runners

A noisy runner is unlikely to fail your build:

- Checks only warn until you set `enforce: 'fail'`, as [warn first, then fail](../README.md#warn-first-then-fail) describes.
- `npx playwright-jankless calibrate` runs your tests several times on unchanged code and shows how much each check varies on your runner. It suggests a `maxIncrease` for each one, which is how much worse a result can get before the check warns or fails. Once `calibrate` shows that a check varies by less than its `maxIncrease`, you can set it to `'fail'`.
- A small change doesn't count, even when it's a large percentage. Going from 0 long frames, which are frames over 50ms, to 1 doesn't fail a check, for example. [Results](../README.md#results) lists the smallest change that counts for each measurement.
- Results are only compared with a baseline, which is an earlier result, from the same CPU model. If there isn't one yet, the check passes without a comparison. GitHub's hosted runners have a few different CPUs, so this happens most in the first few runs. The [CI guide](ci.md#use-a-dedicated-runner-if-you-can) has more about it.

Within one CI job, the total blocking time measured on GitHub's runners varied by about ±2% from run to run, as [measurements.md](measurements.md#noise-on-github-actions) shows.

## Requirements

- Node 20 or later, and `@playwright/test` 1.49 or later. Jankless is tested on 1.49 and on the current version.
- Playwright Test, the `@playwright/test` runner. The bare `playwright` library isn't enough.
- Chromium, which most Playwright projects already have. New headless mode, with `channel: 'chromium'`, isn't required, but it's the closest to real Chrome.
- The `playwright-jankless` package, which installs `jankless` too. They're about 300KB together, and have no third-party runtime dependencies.
- 30–50MB of memory in the test worker for a full-mode `scroll()`, which also records a replay, a video of the scroll. Full mode also opens a second page in the browser for a short time, to analyze screenshots.
- Very little disk space. Each check writes a result file of about 3KB, and baselines and histories are a few KB each. The replay is only saved when the check gets worse, and it's a few hundred KB. Traces aren't written to disk.

## Operating systems

Jankless runs on Linux, macOS and Windows. Its own tests run on Ubuntu and Windows, and it's developed on macOS.

If you can choose, it's best to run your checks on Linux, because results are steadier there than on Windows. With the CPU slowed, Chrome on Windows runs timers at irregular times. On a GitHub Actions Windows runner, the callbacks of a 100ms `setInterval` were up to 588ms apart, but on a Linux runner a 250ms interval ran within a millisecond of its schedule. So on Windows, pages that rely on timers give less steady results.

In one of 11 Windows CI runs, Chrome didn't slow the CPU at all. Every `measure()` and `scroll()` now times a fixed loop to check that the CPU was slowed, and the result includes a note if it wasn't.

## Chromium only

Jankless uses features that only Chromium has, such as the Long Animation Frames API, Chrome's trace of each frame, and slowing the CPU. In Firefox and WebKit projects, checks are skipped with a `jankless-skipped` annotation, and their results are `null`, so a skipped check doesn't look like one that passed.

## Network access and privacy

There's no telemetry. The only network requests Jankless makes are for your page's scripts and their source maps, so that its reports can name minified functions. They go to the same servers your page loads them from, with the page's cookies. Results are only written to files. If you want a summary on a pull request, your workflow or the [GitHub Action](ci.md) posts it.

## Lighthouse, Web Vitals and RUM

- Lighthouse mostly measures how a page loads. Jankless measures the interactions your tests do after that, such as clicks, typing and scrolling a list.
- Real-user monitoring (RUM) and Web Vitals such as Interaction to Next Paint (INP) tell you how your app performs on real users' devices, after a change has been released. Jankless finds a regression in the pull request that causes it, and names the element and the code responsible. It's best to use both.
- A virtualized list only builds the rows that are on screen, and it can show empty space if it builds them too slowly. Dropped frames and INP don't measure that. In full mode, `scroll()` does, from screenshots.

## Headless Chrome and real phones

A CI server running headless Chrome performs very differently from your users' mobile devices, so its results don't tell you how fast your app is for them. You need real-user monitoring for that. Jankless tells you whether a change made an interaction slower, by comparing it with a baseline from the same kind of machine. `measure()` and `scroll()` slow the CPU 4x by default, because on a fast machine a moderately slow interaction might not cause any long frames.

## Framework support

The measurements come from the browser, so they work the same whichever framework rendered the page. It's tested with React, and with Angular both with and without Zone.js. [frameworks.md](frameworks.md) explains how to get your own handler's name in a report when the framework calls it for you.

## Chrome updates

Full mode uses Chrome's trace format, which can change between versions. For example, one field has a different name in Chrome 131 and Chrome 153, and Jankless supports both. This project's tests run against the newest Playwright and Chromium every night, to find changes like that early. If something can't be measured, the result lists it under `unavailable` with the reason.

The API follows semantic versioning, and the JSON results include a `schemaVersion`, which is currently 1.

## Trying it out

The quickest way to try Jankless is [automatic mode](automatic-mode.md), which is one line in your fixtures file. By default it only warns, so it won't fail any tests. Once your main branch has recorded 3 passing runs of a test, later runs are compared with them, and a test that got worse gets an annotation. In CI, that history has to be saved between runs, which the [GitHub Action](ci.md) does for you. To stop using it, you remove the line.
