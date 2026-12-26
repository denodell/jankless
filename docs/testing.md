# Testing

This page is for people working on Jankless itself. Most of the tests need Playwright's browsers, which you can install with `npx playwright install chromium firefox`, and the built packages, which `npm run build` makes. These are the commands to run them:

- `npm run test:unit` runs the unit tests, which don't need a browser.
- `npm run test:integration` runs the integration tests, mostly in Chromium, with a few in Firefox to check that measurements are skipped there. It also runs the end-to-end tests, which use the built packages.
- `npm test` runs all of those, and then the detection tests. Those don't test Jankless itself. They check that Chromium's own performance features still report what Jankless expects, and [measurements.md](measurements.md) has their results.

## Measure code coverage

`npm run coverage` builds the packages, runs the unit, integration and end-to-end tests, and writes a report that you can open at `coverage/index.html`. It includes code that runs in the browser, and code that the end-to-end tests run from the built packages.

The tests run more slowly with coverage, so a few of the timing tests can fail even when nothing is wrong. You still get a report. If those tests pass with `npm test`, you can ignore the failures.

The command fails if statements, branches, functions or lines are under 95%. To measure only some of the tests, you add a project from `playwright.config.ts` after `--`, such as `npm run coverage -- --project=unit`. A run like that covers less of the code, so it's expected to fail the 95% check.
