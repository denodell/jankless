# Mode detection

Quick mode measures how long each input takes to update the screen, and counts the frames that took more than 50ms. Full mode also records a Chrome trace, which adds dropped frames, blank rows in lists, and a CPU profile that names slow functions. It takes longer, so scheduled CI runs use full mode by default, and all other runs, including pull requests, use quick mode.

## Rules

Jankless uses the first of these rules that applies:

1. The `mode` option. You can set it for one call with `jankless.measure(label, action, { mode: 'full' })`, for a file with `test.use({ janklessOptions: { mode: 'full' } })`, or for the whole project in your config's `use`. If you set more than one, a call overrides a file, and a file overrides the project.
2. The `JANKLESS_MODE` environment variable, set to `quick` or `full`, in any letter case. Any other value is an error.
3. A scheduled CI run uses full mode. Jankless detects one from these variables:

   | CI provider     | Variable                         | Value                |
   | --------------- | -------------------------------- | -------------------- |
   | GitHub Actions  | `GITHUB_EVENT_NAME`              | `schedule`           |
   | GitLab CI       | `CI_PIPELINE_SOURCE`             | `schedule`           |
   | Azure Pipelines | `BUILD_REASON`                   | `Schedule`           |
   | CircleCI        | `CIRCLE_PIPELINE_TRIGGER_SOURCE` | `scheduled_pipeline` |

   On other CI systems, you can set `JANKLESS_MODE=full` for your scheduled runs.

4. Anything else uses quick mode.

These rules are for your `measure()` and `scroll()` calls. The measurements that [automatic mode](automatic-mode.md) takes always use quick mode.

Each result includes the mode it used, as `mode`, and the rule that chose it, as `settings.modeSource`. The code for these rules is `detectMode` in `packages/jankless/src/options.ts`.
