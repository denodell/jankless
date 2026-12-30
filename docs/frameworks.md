# Attribution with frameworks

When a user clicks a button in a React or Angular app, the browser calls the framework's code first, and the framework then calls your handler. The Long Animation Frames API (LoAF), which Jankless uses to find slow scripts, only reports the function that the browser called, so it names the framework's code instead of yours. In [full mode](mode-detection.md), Jankless also records a CPU profile, and that does name your handler. You can use full mode for one check with `{ mode: 'full' }`.

This page shows what each one reported in tests with React and Angular, and whether source maps help. The tests are in `tests/integration/frameworks.spec.ts`.

## Test apps

There are three apps. Each has a button whose click handler, `onCheckout`, blocks for 150ms, and a search input whose keydown handler, `onSearchKey`, blocks for 60ms. `scripts/build-test-pages.mjs` builds each app twice with esbuild, both times with source maps. The `prod` build is minified, as it would be in production, and the `dev` build keeps readable names.

| App                     | Path from the event to the handler                                                                             |
| ----------------------- | -------------------------------------------------------------------------------------------------------------- |
| React 19                | One listener per event type on the root container. React's dispatcher finds and calls the component's handler. |
| Angular 21 with Zone.js | Listeners on the elements themselves, each wrapped by Zone.js. This is how most existing Angular apps run.     |
| Angular 21 zoneless     | Listeners on the elements, called through Angular's own wrapper. The default for new Angular apps.             |

The Angular apps are compiled in the browser (JIT), without the Angular CLI. Apps built with the CLI are usually compiled ahead of time (AOT), and that hasn't been tested. JIT and AOT apps register listeners the same way, so the results should be the same.

## LoAF attribution

These are the results for the click, from Chrome 153. They were the same on a Mac and on GitHub Actions. The `invoker` is the element and event that LoAF gives for a script, and `sourceFunctionName` is the function:

| Page                    | LoAF `invoker`            | LoAF `sourceFunctionName`        | Event Timing target |
| ----------------------- | ------------------------- | -------------------------------- | ------------------- |
| React, dev              | `DIV#root.onclick`        | `dispatchDiscreteEvent`          | `button#checkout`   |
| React, prod             | `DIV#root.onclick`        | `QS` (minified)                  | `button#checkout`   |
| Angular + Zone.js, dev  | `BUTTON#checkout.onclick` | `globalZoneAwareCallback`        | `button#checkout`   |
| Angular + Zone.js, prod | `BUTTON#checkout.onclick` | `m` (minified)                   | `button#checkout`   |
| Angular zoneless, dev   | `BUTTON#checkout.onclick` | _(empty: an anonymous function)_ | `button#checkout`   |
| Angular zoneless, prod  | `BUTTON#checkout.onclick` | _(empty)_                        | `button#checkout`   |

Keydown follows the same pattern, with `DIV#root.onkeydown` for React and `INPUT#search.onkeydown` for Angular.

LoAF measured the work correctly every time, with one long frame of at least 150ms for the click, and a shorter one for each key press. It didn't name `onCheckout` or `onSearchKey` in any of the apps:

- With React, it names React's own dispatcher. The invoker is the root container instead of the button, because that's where React adds its listeners.
- With Zone.js, it names the Zone.js wrapper. The invoker is the right element, because the listener is on the element itself.
- With zoneless Angular, the wrapper is an anonymous function, so there's no function name at all.

Event Timing, the browser API that Jankless uses to time inputs, gave the right element every time, including with React.

## Source maps and LoAF

If your page has source maps, Jankless uses them in every mode to turn the minified names from LoAF back into the original ones. `QS` becomes `dispatchDiscreteEvent` in `react-dom-client.production.js`, and the minified name is kept in the script's `generated` field.

That still gives you the framework's function. LoAF only records the function the browser called and its position in the file, so there's nothing about `onCheckout` for a source map to look up. If your app adds its event listeners without a framework, the browser calls your handler directly, and the report names it in quick mode too.

## Linking scripts to interactions

Even when the function in a report is the framework's, the report still tells you which interaction was slow. Each script in `longFrames.topScripts` has a `during` list of the interactions it blocked:

```json
{
  "invoker": "DIV#root.onclick",
  "fn": "dispatchDiscreteEvent",
  "source": "http://localhost:4173/node_modules/react-dom/cjs/react-dom-client.production.js",
  "line": 17873,
  "blockingMs": 111.9,
  "during": ["click on button#checkout"],
  "generated": { "fn": "QS", "source": "http://localhost:4173/frameworks/dist/react.prod.js" }
}
```

Jankless matches scripts to interactions by when they ran, so this works with any framework. Failure messages and the reporter summary start with the element, as in "click on `button#checkout`: 180ms to paint", and then list the scripts.

## Naming the handler with the CPU profile

In full mode, Chrome's trace includes a CPU profile. About every 140µs, V8, Chrome's JavaScript engine, records which function is running and which functions called it. That includes your handler, because it's one of the functions the framework called.

Jankless takes the samples recorded during the interaction, adds them up for each function, and reports the ones that used the most CPU as `profile.hotFunctions`. Each has its self time, which is the time spent in that function, its total time, which includes the functions it called, and its most common callers. This table shows the function with the most self time for the click, followed by the functions that called it:

| Page                    | Profile only                                                                        | With source maps                                                       |
| ----------------------- | ----------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| React, dev              | `busyWait` ← **`onCheckout`** ← `executeDispatch` ← …                               | same, located at `work.js:2`                                           |
| React, prod             | `G0` ← `n` ← `Cm` ← …                                                               | `busyWait` ← **`onCheckout`** ← `processDispatchQueue` ← …             |
| Angular + Zone.js, dev  | `busyWait` ← **`onCheckout`** ← `AppComponent_Template_button_click_1_listener` ← … | same                                                                   |
| Angular + Zone.js, prod | `QN` ← **`onCheckout`** ← `yv_Template_button_click_1_listener` ← …                 | `busyWait` ← **`onCheckout`** ← … ← `executeListenerWithErrorHandling` |
| Angular zoneless, prod  | `V1` ← **`onCheckout`** ← `Eg_Template_button_click_1_listener` ← …                 | `busyWait` ← **`onCheckout`** ← …                                      |

`busyWait` is the slow function in the test pages, and `onCheckout` is the handler that calls it. With source maps, every build in the table names the handler. Without them, the minified React build doesn't.

To get the original names, Jankless takes the position that V8 gives for each function. That's the opening bracket of its parameters, so the minified name is just before it, and Jankless looks that name up in the source map. The position in the bundle is kept as `generated`.

### Source map loading

Jankless fetches source maps with the page's cookies and HTTP credentials, so maps behind a sign-in work. It supports `//# sourceMappingURL` comments, `data:` URLs and the `SourceMap` header. If a page doesn't have source maps, the report uses the names in the bundle. If a script refers to a map that can't be loaded or parsed, the result includes a note about it.

Scripts and maps are kept in memory while the test worker runs, so that the next test doesn't download and decode them again. Jankless still asks the server about each one every time, with the `ETag` it was given, and uses its copy only if the server answers that the file hasn't changed. Rebuilding your app during a run is safe, as long as the server changes the `ETag` when the file changes. A server that doesn't send one gets a full download every time. About 100MB of text is kept, and the files used longest ago go first.

If a script or map takes more than 10 seconds, Jankless gives up on it, and doesn't try that URL again for a minute. Results in that time have the minified names, and the same note.

Index maps, which are maps with `sections`, aren't supported, and the result includes a note about those too.

### Profile limits

- Code that runs in a web worker isn't included. Jankless only uses the profile of the page's main thread.
- V8 sometimes merges a small function into the function that calls it, to run it faster. The profile then counts its time under the caller. In `examples/react-list`, this happens to `expensiveFormat()` in some runs, so the profile names either that function or the `Row` component that calls it. Chrome's developer tools do the same.
- `(program)` in the list is browser work outside JavaScript, such as style, layout and painting. `now` is a call to `performance.now()`.
