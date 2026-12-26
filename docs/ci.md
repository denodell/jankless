# Baselines in CI

A baseline is the earlier result that a check compares with. Results depend on how fast the machine is, so a baseline recorded on your laptop can't be compared with a run in CI. In CI, the baselines come from runs on your main branch instead:

1. On the main branch, the suite runs with `JANKLESS_RECORD_BASELINES=1`. Each check compares with main's previous baseline, then records its new result into the folder set by the `baselineDir` option. That folder is uploaded as an artifact.
   A check that got worse is recorded too, and it doesn't fail the run on main unless it goes over a [budget](../README.md#budgets) you've set. So a regression that you merge becomes the new baseline, and the pull request is the place to catch it.
2. On a pull request, the latest artifact from main is downloaded into a folder, `baselineDir` is set to that folder, and each check compares with main's results. A check that got worse gives a warning, or fails if you've set `enforce: 'fail'`. If main hasn't recorded a baseline for it yet, it passes.

The [GitHub Action](#the-github-action-around-your-test-step) does all of this for you.

Hosted runners don't all have the same CPU, and a check only compares with a baseline from the same CPU model. To build up a baseline for each model, main downloads its previous artifact before it records, and adds to it. If you [use a dedicated runner](#use-a-dedicated-runner-if-you-can), there's only one CPU model to record.

The files in `baselineDir` have the same paths as they would in Playwright's `snapshotDir`, where baselines are saved by default. Each check looks in `baselineDir` first, and then in `snapshotDir`.

## The GitHub Action, around your test step

If you already have a workflow that runs Playwright, you add one step before your test step and one after it. The test step itself doesn't change:

```yaml
- uses: denodell/jankless/setup@v1
- run: npx playwright test # your step, unchanged
- uses: denodell/jankless/report@v1
  if: always()
```

The job needs `permissions: { contents: read, pull-requests: write, actions: read }`. The workflow needs to run on pushes to main as well as on pull requests, because the runs on main record the baselines. [`examples/github-actions/add-to-existing.yml`](../examples/github-actions/add-to-existing.yml) shows a whole workflow.

`setup` downloads main's baselines and sets `JANKLESS_BASELINE_DIR` for the rest of the job, so your Playwright config doesn't need to change. If your config already sets `baselineDir`, you should remove that setting, because Jankless would use that folder and ignore the downloaded baselines. If the run is on the default branch, and it's a push, a scheduled run or a manual run, it also sets `JANKLESS_RECORD_BASELINES=1`.

`report` adds a summary of the results to the GitHub Actions job summary. You don't need to add the Jankless reporter to your config for this. On a pull request, it also posts the summary as a comment, and updates that comment on each push. If a check got worse, the comment includes a [fix brief](../README.md#fix-briefs), which is a description of the problem that you can give to a coding agent. On the default branch, it publishes the recorded baselines.

| Step     | Input               | Default              | Description                                                                                                         |
| -------- | ------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `setup`  | `artifact-name`     | `jankless-baselines` | The name baselines are published under, which `report` uses too. Two suites in one repository need different names. |
| `setup`  | `token`             | `github.token`       | Needs `actions: read` to fetch baselines.                                                                           |
| `report` | `working-directory` | `.`                  | The folder your tests run in, for a monorepo.                                                                       |
| `report` | `results-dir`       | `test-results`       | Playwright's output directory, relative to the working directory.                                                   |
| `report` | `comment`           | `true`               | Post the summary on the pull request.                                                                               |
| `report` | `token`             | `github.token`       | Needs `pull-requests: write` to comment.                                                                            |

`setup` has a `record` output, `true` when the run records baselines, and `report` has a `summary` output with the summary's path. These steps don't upload the results or replays, because most workflows already upload `test-results` or the Playwright report.

## The GitHub Action as one step

If you're starting a new workflow, a single step can run the tests too:

```yaml
# .github/workflows/jankless.yml
name: Jankless
on:
  push: { branches: [main] }
  pull_request:
  schedule: [{ cron: '0 3 * * *' }]
permissions: { contents: read, pull-requests: write, actions: read }
jobs:
  jankless:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - uses: denodell/jankless@v1
```

- **Pull requests** compare with the newest baselines from your default branch, and get the summary as a comment.
- **Pushes to the default branch** compare with the previous baselines, then record and publish new ones. Baselines from other CPU models are kept.
- **Scheduled runs** do the same as pushes, but in [full mode](mode-detection.md), which takes longer and also measures dropped frames and blank rows. All other runs use quick mode. Adding a `schedule` to a workflow that uses `setup` and `report` does the same.
- **Every run** installs Chromium, adds the summary to the job summary, and uploads the results as an artifact, with any [replay videos](../README.md#replays). The job fails if the tests fail.

With either version of the Action, the history that [automatic mode](automatic-mode.md) needs is saved in the same artifact. You enable automatic mode in your fixtures file, and there's nothing to add to the workflow.

| Input                   | Default                  | Description                                                                                                                                              |
| ----------------------- | ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `command`               | `npx playwright test`    | The command that runs the tests. An `npm run` command needs to end with `--`, such as `npm run test:e2e --`, so the Action can add Playwright arguments. |
| `working-directory`     | `.`                      | The folder to run in, for a monorepo.                                                                                                                    |
| `results-dir`           | `test-results`           | Playwright's output directory.                                                                                                                           |
| `comment`               | `true`                   | Post the summary on the pull request.                                                                                                                    |
| `install-browsers`      | `true`                   | Install Chromium and its system dependencies first.                                                                                                      |
| `artifact-name`         | `jankless-baselines`     | The name baselines are published under. Two suites in one repository need different names.                                                               |
| `results-artifact-name` | a name unique to the job | The name results and replays are uploaded under.                                                                                                         |
| `token`                 | `github.token`           | Needs `actions: read` to fetch baselines and `pull-requests: write` to comment.                                                                          |

The Action has two outputs: `outcome`, which is `passed` or `failed`, and `summary`, which is the summary's path. GitHub gives pull requests from forks a read-only token, so the Action can't comment on those, but their summary is still in the job summary. The `snapshot-dir` input from 1.0.0 doesn't do anything now, so you can remove it.

## The same steps without the Action

If you want to write the GitHub workflow yourself, these are the steps the Action takes. On another CI system, the steps are the same, but you use that system's own way to save files from one run and download them in the next:

```yaml
# .github/workflows/jankless.yml
name: Jankless
on:
  push:
    branches: [main]
  pull_request:
permissions: { contents: read, pull-requests: write, actions: read }

jobs:
  jankless:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 20, cache: npm }
      - run: npm ci
      - run: npx playwright install --with-deps chromium

      # Start from main's latest baselines, on every branch. On main this keeps other CPU
      # models' baselines, so the artifact accumulates one file per CPU model.
      - uses: dawidd6/action-download-artifact@v6
        continue-on-error: true # the very first run has no artifact yet
        with:
          workflow: jankless.yml
          branch: main
          name: jankless-baselines
          path: jankless-baselines

      - name: 'Pull request: compare with main'
        if: github.event_name == 'pull_request'
        run: npx playwright test
        env:
          JANKLESS_BASELINE_DIR: jankless-baselines

      - name: 'Main: compare, then record baselines'
        if: github.ref == 'refs/heads/main'
        run: npx playwright test
        env:
          JANKLESS_BASELINE_DIR: jankless-baselines
          JANKLESS_RECORD_BASELINES: 1

      - name: 'Main: publish baselines'
        if: github.ref == 'refs/heads/main'
        uses: actions/upload-artifact@v4
        with:
          name: jankless-baselines
          path: jankless-baselines
          retention-days: 90
```

`JANKLESS_BASELINE_DIR` sets `baselineDir`, and automatic mode saves its history there too. `dawidd6/action-download-artifact` is a third-party action. It's here because it can find main's latest artifact by workflow and branch, and GitHub's own `actions/download-artifact` needs the ID of the run to download from.

### Post the summary on the pull request

With `reporter: [['list'], ['playwright-jankless/reporter']]` in your config, each run writes the summary and adds it to the GitHub Actions job summary. If you don't use the reporter, you can run `npx playwright-jankless summary --github-summary` after the tests to do the same. This step then posts the summary as a comment on the pull request:

```yaml
- name: 'Pull request: comment with the summary'
  if: github.event_name == 'pull_request' && always()
  env:
    GH_TOKEN: ${{ github.token }}
  run: gh pr comment ${{ github.event.pull_request.number }} --body-file test-results/jankless/summary.md --edit-last --create-if-none
```

`--edit-last` updates the previous comment, so each push doesn't add a new one.

### Run full mode on a schedule

Scheduled runs use full mode automatically, as [mode detection](mode-detection.md) describes. All you need to add to the workflow above is a `schedule:` trigger under `on:`. A scheduled run is on the main branch, so the "Main" steps run, and each check compares with the last scheduled run and records a new baseline. Full-mode baselines are separate from quick-mode ones, and the artifact includes both.

## Use a dedicated runner if you can

In this project's CI, GitHub's hosted `ubuntu-latest` runners had three different AMD EPYC CPUs, and the fastest was 1.5x faster than the slowest. [measurements.md](measurements.md#noise-on-github-actions) has the figures. You can still use hosted runners, because the artifact collects a baseline for each CPU model over time. Until a model has one, a pull request that runs on it isn't compared. It passes, and its result says "No baseline for this machine".

A self-hosted or larger dedicated runner, such as `runs-on: [self-hosted, linux]` or a GitHub larger runner, runs every job on the same hardware, so every check is compared every time. If the machine does other work while the tests run, the results get noisier.

## Recipe tests

The steps on this page are tested on every pull request to Jankless, against the site in `examples/plain-site`. A script, `scripts/verify-ci-recipe.sh`, records baselines as main would, then runs as a pull request and checks that every result was compared. It also adds a deliberate regression and checks that the run fails. The script can't test downloading an artifact from another workflow run. That's tested by running the Action itself, which happens in the same workflow.
