# Releasing

This page is for maintainers of Jankless. The four packages, `jankless`, `playwright-jankless`, `chrome-jankless` and `jankless-mcp`, are released together with the same version number. [Changesets](https://github.com/changesets/changesets) sets the version, and pushing a version tag starts the release workflow, `.github/workflows/release.yml`, which uploads the packages to npm for a maintainer to approve.

1. Each pull request that changes something for users includes a changeset. `npx changeset` asks which packages changed and whether it's a patch, minor or major change, and writes a file to `.changeset/`. The four packages are in one `fixed` group in `.changeset/config.json`, so a changeset for any of them updates the version of all four.
2. When it's time to release, you run `npx changeset version` on a new branch. It updates the version in all four `package.json` files, and moves the text of the changesets into each package's `CHANGELOG.md`. You can edit the changelogs to make them easier to read.
3. On the same branch, `npm run release:check` builds the packages and runs `npm publish --dry-run` for each of the four. Its output lists the files in each package. They should all have `dist/`, `README.md`, `LICENSE` and `package.json`, and `playwright-jankless` should also have `skills/`. If that looks right, you commit the new versions and changelogs, and merge the branch to `main` with a pull request.
4. You tag the merged commit on `main` with the new version, such as `git tag v1.1.0 && git push origin v1.1.0`, and that starts the release workflow. It checks that the tag matches the version of all four packages and is on `main`, and runs the linter, the type check and the unit tests. Then it uploads each package to npm as a staged version, which isn't public yet. It also creates the GitHub release from `playwright-jankless`'s changelog, and moves the major version's tag, such as `v1`, to this release, because workflows use the GitHub Action as `denodell/jankless@v1`. From then on, workflows that use `@v1` run the new Action, but the npm packages aren't public yet, so it's best to do the next step right away.
5. A maintainer approves each staged version to make it public. You can do that under the Staged Packages tab on npmjs.com, or with `npm stage approve <stage-id>`, where `npm stage list` gives the ID, and you need two-factor authentication. The other packages depend on `jankless`, so it has to be approved first, then `playwright-jankless` and `chrome-jankless`, and then `jankless-mcp`.

The README on npm for `playwright-jankless` is a copy of the one at the root of this repository, with its links changed to full GitHub URLs. The copy is made each time the package is packed, so there's nothing to commit.

## npm access

The release workflow uses npm's trusted publishing, so there's no npm token stored in GitHub. Each package has a trusted publisher under its Settings tab on npmjs.com, with these values: GitHub Actions, the user `denodell`, the repository `jankless` and the workflow `release.yml`. Direct publishing is disabled for the trusted publisher, so the workflow can stage a version but can't make it public.

npm only lets you add a trusted publisher to a package that already exists. So the first version of a new package has to be published manually with `npm publish`, after any of the other packages that it depends on.

## Chrome and Playwright updates

CI runs a fixed version of Playwright, and that sets the version of Chromium too. A separate workflow, `latest.yml`, runs the tests against the newest Playwright every night, so you find out about a change in Chrome's trace format or performance APIs before users do.
