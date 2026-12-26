# How it works

This page explains how Jankless takes its measurements: which browser features it uses and why, how it decides which slow frames an interaction caused, and how it compares results with a baseline. You don't need any of this to use Jankless, but it can help when a result surprises you. The test results behind these decisions are in [measurements.md](measurements.md).

## Browser signals and their limits

| Source                       | Gives                                                                                                                                                                                                                        | Limits                                                                                                                                                                             |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Long Animation Frames (LoAF) | Frames over 50ms, with `blockingDuration`, `firstUIEventTimestamp`, and the scripts that ran: invoker, source, function, start time and duration                                                                             | The 50ms threshold is fixed. In practice, about 40ms of script is enough to go over it, because rendering adds to the frame.                                                       |
| Event Timing                 | Each input's time to the next paint, with `interactionId` and `target`                                                                                                                                                       | Doesn't report inputs that took under 16ms, and rounds to 8ms steps. Covers clicks, taps, keys and pointer events, but not scrolling or wheel events.                              |
| Chrome trace (full mode)     | Whether each frame was presented, partly presented, dropped or had nothing to update, and a CPU profile. With `refreshRate: 120`, also how long each main-thread frame took, and with `scroll()`, a screenshot of each frame | Chromium only, in a format that can change between versions. A trace with screenshots is 12–22MB for one fast scroll, so Jankless discards each trace as soon as it's been parsed. |

A common way to measure frame rate is to time `requestAnimationFrame` callbacks. Jankless doesn't, because neither way of doing it is accurate. The timestamp passed to the callback is the time the frame was scheduled for, so it can look fine when the frame was late. If you call `performance.now()` in the callback instead, you count too many dropped frames, because a late callback doesn't always mean a dropped frame.

LoAF can't count dropped frames either. The browser scrolls on a separate thread, called the compositor, so the page can keep scrolling while the main thread is blocked. Only the trace counted dropped frames accurately, as the [scroll-blocking table](measurements.md#scroll-blocking-table) shows.

A script in the page collects the LoAF and Event Timing entries. If one entry causes an error, the script moves on to the next one, so the rest are still recorded. Anything it couldn't measure goes in the result's `unavailable` list, and your test doesn't get an error.

## Steps in one measurement

1. The CPU is slowed, by 4x unless you change it. On a fast machine, a moderately slow interaction might not cause any long frames without this.
2. Your action runs once as a warm-up, and that result is discarded. The first input on a page can be slow even when the page does no work.
3. Before each run, the page is reloaded, unless you set the `reset` option. With `reset: 'none'`, the page is left as it is, and with a function, Jankless calls your function instead of reloading. The run then starts once the page has loaded and has gone 500ms without a long frame. If that hasn't happened after 5 seconds, the run starts anyway, and the result includes a note about it.
4. Your action runs, and Jankless measures from just before it until your action has finished and at least half a second has passed since its last input. That includes any work that starts within half a second, such as in a short timer. If the work starts later than that, your action should include an `expect` for its result, so that the measurement doesn't end too early. Full mode marks the start and end in the trace and only counts frames between them, as [trace-categories.md](trace-categories.md#frame-counting) explains.
5. The result is the median of all the runs, and there are 5 unless you change `runs`. A single run has so few frames that one or two dropped by chance can change its result a lot.

## Classify long frames

Only long frames caused by an interaction count in a result. Jankless decides whether each one was caused by an interaction, by the page loading, or by something in the background. It uses the first of these rules that applies:

1. If only `setInterval` callbacks ran in the frame, it's background, or load if the page was still loading. An interval can happen to run during a click, but it would have run whatever the user did.
2. If the frame handled an input, which LoAF shows with a `firstUIEventTimestamp` above 0, it's an interaction. The one exception is a frame that was already running when the input arrived, and in which no script ran after that.
3. If the frame started between an input and the paint that followed it, according to Event Timing, it's an interaction. A frame that was already running when the input arrived isn't, because the input didn't cause it. The delay it added is still part of the input-to-paint time.
4. If there was a scroll event during the frame, it's an interaction. Event Timing doesn't report scrolling, so Jankless listens for scroll events itself.
5. If the frame started before the page finished loading, or within 50ms after, it's load.
6. If the frame started less than a second after an input, or less than a second after the paint that followed it or a scroll event, it's an interaction. This includes work that starts a little later, such as a debounced search, or a fetch that renders when it returns, because the user is still waiting for the result. Event Timing doesn't report inputs that took under 16ms, so Jankless also listens for `pointerdown` and `keydown` itself.
7. If an event listener for an input ran in the frame, it's an interaction. This is a fallback, in case LoAF and Event Timing didn't report the input.
8. Anything else is background.

Rule 6 can be wrong. If a background `setTimeout` happens to run within a second of an input, it counts as that input's work. That's rare in `measure()`, because each run only starts once the page has gone quiet.

### Name the script and the element

A frame can include more than one script, so Jankless looks at each script separately. If a script in an interaction's frame started before the input arrived, such as a timer that was already running, it isn't listed as a cause, and its time isn't counted. Each script that is listed has the interactions it blocked in `during`. With a framework, the script's name is often the framework's instead of your handler's, as [frameworks.md](frameworks.md) explains.

The element a user clicks is often a `span` inside a button. Jankless reports the button, by finding the nearest parent that matches `button, a, input, select, textarea, [role], [tabindex]`. If a click removes its own element from the page, Event Timing has no target, and Jankless uses the element that LoAF gives instead, such as `BUTTON#vanish.onclick`.

## Full-mode frame counting

- The trace can report a frame as both presented and dropped, and Jankless counts it as both, so it adds one to the presented frames and one to the dropped ones. It happens when the compositor scrolls the page on time but the main thread is too busy to update what's on it.
- `frames.onTimePercent` is the share of those frames that were presented, including any that were only partly presented. It's `null` if nothing on the page changed during the measurement.
- The CPU profile only includes the page's main thread, so code in web workers isn't in it.

## Baseline comparison

The README covers [what a baseline belongs to](../README.md#baselines) and [when a check counts as worse](../README.md#results). These are the reasons for some of those rules:

- A result is only compared with a baseline from the same CPU model, because hosted runners with different CPUs differ by up to 1.5x in speed, as [measurements.md](measurements.md#noise-on-github-actions) shows. If there isn't one, the result lists the models that do have a baseline.
- Each measurement has a floor, and a check only gets worse if the increase is more than that. Without one, going from 0 long frames to 1 would be an infinite increase. The floor for input-to-paint is 16ms, because Event Timing rounds to 8ms steps and one step of rounding shouldn't count.
- Frames on time are compared by the share that was late. If they fall from 95% to 81%, that looks like a drop of about 15%, which is within the default 15% allowance. But the late frames went from 5% to 19%, which is nearly four times as many, so Jankless compares those instead.
- Total blocking time is the noisiest measurement, so it's only checked with `gateTotalBlocking: true`.
- [`calibrate`](../README.md#choose-maxincrease) suggests how much of an increase to allow for each check. It looks at how much the medians vary from run to run, because medians are what a baseline comparison uses. It doesn't compare with your baselines or change them.

## Packages and the driver interface

This section is for people who work on Jankless, or who want to write an adapter for another browser library. There are four packages:

- `jankless` is the measuring engine. It includes the `jankless` command and the functions in `jankless/adhoc`. It doesn't depend on Playwright, but it does need Chromium, because it uses the Chrome DevTools Protocol and Chrome's trace.
- `playwright-jankless` is the adapter for Playwright. It also adds the parts for Playwright tests: the fixture, `toBeSmooth()`, automatic mode, the reporter, and the `calibrate` and `init-agents` commands.
- `chrome-jankless` is an adapter built on `puppeteer-core`. It starts the Chrome that's installed on your machine, or joins one that's already running.
- `jankless-mcp` is the MCP server. It uses `chrome-jankless` unless you start it with `--adapter playwright-jankless`.

The engine controls the browser through an interface called a driver, which is defined in `packages/jankless/src/driver.ts`. It has functions such as running code in the page, reloading, taking a screenshot and recording a trace. Each adapter has its own version, such as `packages/playwright-jankless/src/driver.ts`. A lint rule stops the engine from importing Playwright.

`npx jankless measure` needs an adapter to open the browser. It looks for one in your project first, then in the `node_modules` that the `jankless` package is installed in, and loads `<adapter>/adapter` from it. That file exports an object with functions that open a page, do the steps and find the element to scroll. It can also add its own commands. `npx jankless summary` and `npx jankless brief` only need the result files from an earlier run.
