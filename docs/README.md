# Documentation

The [main README](../README.md) covers installing Jankless and writing a first check. These pages go into more detail, and [faq.md](faq.md) is the one to read if you're still deciding whether to use it.

| Page                                       | What it covers                                                                                                                           |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| [faq.md](faq.md)                           | Questions teams ask first: suite time, noisy runners, requirements, privacy, and how it differs from Lighthouse and real-user monitoring |
| [ci.md](ci.md)                             | Baselines in CI: the GitHub Action, the same steps without the Action, dedicated runners, and full mode on a schedule                    |
| [automatic-mode.md](automatic-mode.md)     | `withJankless()`: measuring every test, the rolling history, and its limits                                                              |
| [ad-hoc.md](ad-hoc.md)                     | Measuring a running page without writing a test: `npx jankless measure`, the MCP server, and `jankless/adhoc`                            |
| [list-detection.md](list-detection.md)     | How blank rows are detected, the thresholds, and measured results                                                                        |
| [frameworks.md](frameworks.md)             | Which function a report names in React and Angular apps, and how full mode finds your handler                                            |
| [how-it-works.md](how-it-works.md)         | The browser features it uses and their limits, how frames are classified, and how baselines are compared                                 |
| [mode-detection.md](mode-detection.md)     | How quick or full mode is chosen                                                                                                         |
| [trace-categories.md](trace-categories.md) | Which trace categories full mode records, and how much time tracing adds                                                                 |
| [measurements.md](measurements.md)         | The evidence behind the defaults: dropped frames, runner noise and hardware, touch scrolling on Linux, and detecting the headless mode   |
| [testing.md](testing.md)                   | Running the tests, and measuring code coverage                                                                                           |
| [releasing.md](releasing.md)               | How a release is made                                                                                                                    |
