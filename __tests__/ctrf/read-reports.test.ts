import { copyFileSync, mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve, sep } from "node:path";
import { expect, it } from "vitest";
import { readReportsFromGlobPattern } from "../../src/ctrf/core/src/methods/read-reports.js";

const fixtureDirectory = "ctrf-reports";
const filePattern = "*.json";

it("preserves escaped brackets in report glob patterns", () => {
	const directory = mkdtempSync(join(tmpdir(), "ctrf-escaped-glob-"));
	try {
		const reportsDirectory = join(directory, "reports[1]");
		mkdirSync(reportsDirectory);
		copyFileSync(
			join(fixtureDirectory, "ctrf-report.json"),
			join(reportsDirectory, "result.json"),
		);
		const pattern = `${directory.split(sep).join("/")}/reports\\[1\\]/*.json`;
		const reports = readReportsFromGlobPattern(pattern);

		expect(reports).toHaveLength(1);
		expect(reports[0].results.summary.tests).toBe(10);
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
});

it("reads reports using a forward-slash glob", () => {
	const reports = readReportsFromGlobPattern(
		`./${fixtureDirectory}/${filePattern}`,
	);

	expect(reports).toHaveLength(1);
	expect(reports[0].results.summary.tests).toBe(10);
});

it.runIf(process.platform === "win32").each([
	["relative", join(fixtureDirectory, filePattern)],
	["absolute", resolve(fixtureDirectory, filePattern)],
])("reads reports using the %s Windows glob", (_kind, pattern) => {
	const reports = readReportsFromGlobPattern(pattern);

	expect(reports).toHaveLength(1);
	expect(reports[0].results.summary.tests).toBe(10);
});
