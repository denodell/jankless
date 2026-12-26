# Blank rows in lists

A virtualized list only builds the rows that are on screen, and removes them once they've scrolled away. If it can't build new rows fast enough, the user scrolls through empty space. The frame rate doesn't show this: in the slowest test list below, 97% of the frames were on time, but the list was blank in 91% of the screenshots.

In [full mode](mode-detection.md), which also records a Chrome trace, `jankless.scroll()` takes screenshots while the list scrolls, and finds the frames where the list is mostly empty. The [README](../README.md#scroll-a-list) covers how to use it, and this page explains how it works.

![A drawn list frame next to a blank one](hero.png)

## Judging a frame

This is what happens in each measured run:

1. Before the scroll, Jankless works out which colors count as blank, and takes a screenshot of the list while it isn't moving. This is the reference that every frame is compared with.
2. The list scrolls while Chrome records a screenshot of each frame, about 200 for a fast scroll that lasts 3.3 seconds.
3. Afterwards, each screenshot is cropped to the list, without its borders or scrollbars, and Jankless measures how much of the list is drawn. The reference is measured the same way.
4. A frame is blank if less than half as much of the list is drawn as in the reference.

### Counting drawn lines

Even a fully drawn list is mostly background, such as padding and the space between rows, so counting background pixels doesn't tell you whether the rows are there. Jankless counts lines instead. A line is a row of pixels when the list scrolls vertically, or a column of pixels when it scrolls horizontally. It has content if at least 1% of its pixels are something other than a blank color, with a minimum of 2 pixels. A pixel counts as blank if its red, green and blue values are each within 24 of a blank color, because JPEG compression changes colors slightly.

In the test list, each row is 80 pixels tall and has a 70-pixel poster in it. So 70 of every 80 lines have content, and a fully drawn list measures 87.5%. Each list is only compared with its own reference, so a design with a lot of white space doesn't count as blank.

### Blank colors

These are options for `scroll()`, such as `{ list: { placeholders: ['.skeleton-row'] } }`:

- `list.background` is the list's background color. By default it's `'auto'`, which uses the background color of the list, or of the nearest parent that has one. If there isn't one, it uses white, and the result includes a note about it. You can also set it to any CSS color.
- `list.placeholders` is for other colors that should count as blank, such as skeleton rows. Each entry is a CSS color, or a selector for an element whose background color should be used. If a selector doesn't match anything at the start of a run, it's ignored, and the result includes a note about it.

### Detecting a virtualized list

While the list scrolls, Jankless counts the elements that are removed from it. If at least 3 are removed in a run, the list counts as virtualized, and `list.virtualized` is `true` in the result. An ordinary page doesn't remove elements as it scrolls, and neither does an infinite list that only adds rows.

If a list isn't virtualized, its rows are usually all built before the scroll, so they can't be late. A blank frame usually means that part of the page is just emptier, such as a wide space between two sections. So blank frames are still reported, with a note, but they don't make a check fail or warn, and the replay doesn't mark them. If the detection gets your list wrong, you can set `list: { virtualized: true }` or `false`.

### Decoding in the browser

The screenshots are JPEGs, and Jankless decodes them in the Chromium that's already running, in a separate page that it opens after the scroll and then closes. That way it doesn't need an image library, and Chrome decodes images quickly: 200 frames took about 0.5s to decode and measure on a Mac, and 1.2s on a GitHub Actions runner. The extra page has its own browser context, so it can't affect the page being measured.

The code that counts lines is in `packages/jankless/src/list/coverage.ts`.

## Replays

A replay is a video that shows what happened during the scroll, so you can watch the rows go missing. It's attached to the test as `jankless replay: <label>`. The [README](../README.md#replays) covers when you get one.

![A replay frame: the empty list is outlined in black and tagged "Blank: rows not rendered yet". Below it, large type reads 60 frames per second beside a chart of the frame rate.](replay-frame.png)

The list has an outline around it. On a blank frame, the outline turns black and a tag says **Blank: rows not rendered yet**. Below the list is the frame rate over the last 250ms, which turns red when frames are being dropped, next to a chart of the frame rate over the whole run. The video plays at a quarter of real speed, because at 60 frames per second a blank frame only lasts 16ms.

Recording a video slows the browser down, so Jankless makes one extra run for the replay after the measured runs, and doesn't include it in the results. With `replay: 'off'`, it skips that run. The video is the same size as the page, up to 1280px on its longer side. It comes from Chrome's screencast, because the screenshots in a trace are at most 500px and would be too small to see much in.

The video is a WebM file, which Jankless encodes in the browser with the WebCodecs API, so it doesn't need a video library. A 3.3-second scroll becomes a 15-second replay of about 500KB, and took less than a second to encode on a Mac.

## Results

These results come from the test list, `test-pages/list.html`, in a 600×600 window. It was scrolled 20,000px at 6,000px/s with the mouse wheel, without slowing the CPU. Each result is the median of 3 runs on a Mac, with Chrome 153. The time per row is how long each row takes to build, and overscan is how many extra rows are built outside the visible area on each side. "Least drawn" is how much of the list was drawn in the emptiest frame, compared with the reference:

| List                                                               | Frames on time | Dropped | **Blank frames** | Least drawn |
| ------------------------------------------------------------------ | -------------- | ------- | ---------------- | ----------- |
| Cheap (0ms per row, overscan 2)                                    | 100%           | 0       | **0%**           | 100%        |
| Moderate (4ms per row, overscan 2)                                 | 100%           | 0       | **0%**           | 100%        |
| Costly (15ms per row, no overscan)                                 | 97.2%          | 6       | **90.7%**        | 0%          |
| Costly, dark background (`#202020`)                                | –              | –       | **> 50%**        | –           |
| Horizontal, cheap / costly rows as above                           | –              | –       | **0% / 92.2%**   | 100% / 0%   |
| Skeleton rows (gray for 250ms), without / with `list.placeholders` | –              | –       | **0% / 97.5%**   | 89.6% / 0%  |

A dash means the value wasn't recorded. The skeleton rows are why `list.placeholders` exists: without it, gray rows count as drawn, and the list looks fine.

The results on GitHub Actions were nearly the same. The cheap list was 0% blank and the costly list was 92.2% blank, with 97.2% of its frames on time. The horizontal lists were 0% and 92.6% blank, and the skeleton rows were 0% and 97.5% blank.

## Limitations

- Blank rows are only measured in full mode, because quick mode doesn't take screenshots.
- The list has to be on screen and have some content in it at the start. If everything in it is the same color as its background, the measurement is reported as unavailable.
- Any part of the list outside the browser window isn't measured.
- If the list didn't scroll in any of the runs, `list` is `null` and the reason is in `unavailable`. It isn't reported as 0% blank.
- The browser has to do the scrolling, so that the element's `scrollTop` or `scrollLeft` changes. Some components, such as the Monaco code editor, handle wheel events themselves and move their content with CSS transforms. `scroll()` reports that nothing scrolled in those.
- `input: 'touch'` needs a touch-enabled page, and `scroll()` throws an error without one.
- `distance: 'end'` stops after 20,000px, because a long list would take too long to scroll and produce a very large trace. The end of the test list is 399,400px away, which would take over a minute for each run.
- `input: 'keys'` presses a key at most 100 times in each run. In the result, `scroll.keyPresses` is the number of presses. `input.interactions` can be lower, because the browser doesn't report presses that took under 16ms.
