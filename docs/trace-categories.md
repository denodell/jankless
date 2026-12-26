# Trace categories and tracing overhead

Full mode records a Chrome trace for each run. A trace is Chrome's own log of what the browser did, and its events are grouped into categories that can be recorded separately. This page explains which categories Jankless records and why, how it counts the frames in a trace, and how much time tracing adds. The measurements are from a Mac, with Chrome 153 and Playwright 1.63, unless the text says otherwise.

## Category sizes

Recording more categories makes a trace larger. To find the smallest set that has the events Jankless needs, the same interaction was traced with different categories. It was ten wheel scrolls on a page whose scroll handler blocks for 25ms, with a `performance.mark()` before and after. A ✓ means that the trace included that event:

| Categories                                                                                                                                                           | Trace size | Events | PipelineReporter | AnimationFrame | EventLatency | Marks |
| -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- | ------ | ---------------- | -------------- | ------------ | ----- |
| A broad developer tools set (`devtools.timeline`, `disabled-by-default-devtools.timeline`, `…timeline.frame`, `benchmark`, `cc`, `viz`, `gpu`) + `blink.user_timing` | 2,148KB    | 11,048 | ✓                | ✓              | ✓            | ✓     |
| `disabled-by-default-devtools.timeline.frame` + `blink.user_timing`                                                                                                  | **240KB**  | 749    | ✓                | –              | –            | ✓     |
| `benchmark` + `blink.user_timing`                                                                                                                                    | 974KB      | 4,194  | ✓                | –              | ✓            | ✓     |
| `cc` + `blink.user_timing`                                                                                                                                           | 851KB      | 3,888  | ✓                | –              | ✓            | ✓     |
| `…timeline.frame` + `input` + `blink.user_timing`                                                                                                                    | 633KB      | 2,928  | ✓                | –              | ✓            | ✓     |
| `…timeline.frame` + `devtools.timeline` + `blink.user_timing`                                                                                                        | **368KB**  | 1,350  | ✓                | ✓              | –            | ✓     |
| `devtools.timeline` + `blink.user_timing`                                                                                                                            | 188KB      | 604    | –                | ✓              | –            | ✓     |

These are the events in the table, and the categories they come from:

- `PipelineReporter` says whether each frame was presented or dropped. It's recorded with any of `cc`, `benchmark` or `disabled-by-default-devtools.timeline.frame`, and the last one gives by far the smallest trace.
- `AnimationFrame` gives the duration of each main-thread frame, and is in `devtools.timeline`. It's only needed with `refreshRate: 120`, where Jankless predicts how the page would do on a 120Hz screen.
- `performance.mark()` calls are in `blink.user_timing`. Each one includes its time on the page's clock, so Jankless can match events in the trace to the page.
- `EventLatency` gives the time that an input started. Only the tests in `tests/detection/` use it, because Jankless adds its own marks instead.

Jankless records these categories, which are defined in `packages/jankless/src/trace/categories.ts`:

| Use                                                           | Categories                                                         | Size for this interaction                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------------------------------ |
| Presented and dropped frames (always in full mode)            | `disabled-by-default-devtools.timeline.frame`, `blink.user_timing` | 240KB                                      |
| Plus the 120Hz prediction (`refreshRate: 120`)                | + `devtools.timeline`                                              | 368KB                                      |
| Plus the CPU profile (always in full mode)                    | + `disabled-by-default-v8.cpu_profiler`                            | Not measured. 147KB in total for one click |
| Plus screenshots (`scroll()`'s measured runs, for blank rows) | + `disabled-by-default-devtools.screenshot`                        | 12–22MB for a fast scroll that lasts 3.3s  |

The first set is about 9x smaller than the broad set in the previous table, and records the same frames.

## Frame counting

Jankless adds a `playwright-jankless:start` mark before your action and a `playwright-jankless:end` mark after it, and only counts the frames between them. Frames outside the marks can be misleading. For example, most traces include a dropped frame about 550ms before the first input, which belongs to the blank page that Playwright opens first and not to your page.

A single frame can have more than one `PipelineReporter` event:

- If the events are exact repeats, the frame is counted once.
- If the frame is reported as both `STATE_PRESENTED_ALL` and `STATE_DROPPED`, it's counted as both, so it adds one to each count. This is what happens when a scroll handler blocks the main thread: the browser still scrolls the page on time, but the page's own update is late. If Jankless only counted the frame as presented, you wouldn't know about the late update.

Jankless only counts frames from the page's own process, because the browser's other processes present frames too. An iframe from another site can run in its own process. Its frames aren't counted, and the result includes a note about it.

`frames.total` is the presented frames plus the dropped ones. Frames marked `STATE_NO_UPDATE_DESIRED` had nothing to update, so they aren't counted. If that's true of all the frames, `onTimePercent` is `null` instead of 100.

## Tracing overhead

`tests/integration/tracing-overhead.spec.ts` measures the same interactions in quick mode and in full mode, to check that tracing doesn't change the results. It makes 5 runs of each, with the CPU slowed 4x. These results are from before the CPU profile was added to full mode:

| Interaction          | Long frames (quick / full) | Longest frame   | Input-to-paint p95 | Time per `measure()` |
| -------------------- | -------------------------- | --------------- | ------------------ | -------------------- |
| Click, 150ms handler | 1 / 1                      | 152.8 / 152.8ms | 152 / 160ms        | 4.7s / 4.8s          |
| Typing, 60ms keydown | 3 / 3                      | 64.3 / 65.0ms   | 64 / 64ms          | 6.5s / 6.5s          |
| Scroll, 70ms handler | 5 / 5                      | 87.2 / 87.7ms   | n/a / n/a          | 6.9s / 7.2s          |

The number of long frames was the same in both modes, and the longest frames were within 0.7ms. Input-to-paint was within 8ms, which is one Event Timing rounding step. That's too small to affect a check, which only counts an increase of more than 16ms over its baseline. Full mode took 1–4% longer.

The test was run again after the CPU profile was added. The number of long frames and the input-to-paint times were the same in both modes, and the longest frames were within 1.8ms. The profile did make full mode slower: it took 6–13% longer than quick mode on the Mac, and 7–22% longer on GitHub Actions, where one click went from 4.96s to 6.06s. The test runs in CI, so a change to full mode that affected the results would fail it.

Each mode still has its own [baselines](../README.md#baselines), so a full-mode run isn't compared with a quick-mode one.
