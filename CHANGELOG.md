## Unreleased

- Keep test names, suites and commit messages with a pipe or a line break in one cell of the Markdown tables.

## 1.6.0 - 2026-12-19

- Publish test reports to the pull request **Artifacts** tab with `pr-artifact`.
  Markdown is the default; choose `pr-artifact-format: html` for the built-in
  HTML report, or supply a custom Handlebars template with
  `pr-artifact-template-path`. PR artifacts require the GitHub.com public
  preview and `pull-requests: write`.
- The built-in HTML report shows a run overview, a pass-rate chart, and
  expandable test rows with failures and flaky tests first. Search, filter,
  and group results, and inspect assertions, retry history, and screenshots.
  The overview and expandable diagnostics work without JavaScript.
- Use `pr-artifact-name` to keep separate reports for suites or matrix jobs.
  Reports are associated with the triggering PR head commit; repeated
  publications retain version history. Publication honors `on-fail-only` and
  warns on errors without interrupting other report destinations.

## 1.5.0 - 2026-12-05

- Support Windows backslash report paths while preserving existing escaped glob patterns; verify both forms on native Windows CI.
- Draw each run before a retry in the timeline on the thread it records (`threadId` on `retryAttempts` entries, from CTRF 0.3.0), falling back to its test's thread.
- Pass the `junit-to-ctrf` integration's `options` (`output`, `toolname`, `useSuiteName`, `env`) to the converter, and skip the conversion when the integration has `"enabled": false`.
- Update dependencies, including JUnit conversion fixes for direct root testcases and unnamed suites, and rebuild the bundled Action.

## 1.4.0 - 2026-11-21

- Add the `timeline-report` input: a Mermaid Gantt chart of when each test ran on each thread or worker, with per-thread busy and idle time and a table of test timings.
- Honor proxy and bypass environment variables for GitHub API calls, including authenticated CONNECT proxies and artifact redirects.

- Preserve nested IDs, input specification versions and run-level errors during merge/grouping; renew derived report IDs and record direct source provenance while retaining existing name-based historical test matching.
- Update CTRF to 0.6.0 for specification 0.3.0 and refresh AI, JUnit, Teams and Handlebars integrations, dependencies and tooling.
- Bundle all CTRF schemas and retain compatibility with legacy report inputs.
