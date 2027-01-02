import type { CTRFReport, Test } from "ctrf";
import { context } from "@actions/github";
import { generateMarkdown } from "../../src/handlebars/core.js";
import { BuiltInReports } from "../../src/reports/core.js";
import { readTemplate } from "../../src/utils/index.js";

// vitest.config.ts replaces this package with a mock that has no helpers
vi.mock(
	"handlebars-helpers-ctrf",
	() => import("../../node_modules/handlebars-helpers-ctrf/dist/index.js"),
);
vi.mock("@actions/core");
vi.mock("@actions/github", () => ({
	context: {
		serverUrl: "https://github.com",
		repo: { owner: "test-owner", repo: "test-repo" },
		sha: "abc123",
		ref: "refs/heads/main",
		workflow: "test",
		job: "test-job",
		runNumber: 1,
		runId: 12345,
		apiUrl: "https://api.github.com",
		action: "test-action",
		actor: "test-actor",
		eventName: "push",
		payload: {},
	},
}));

const NAME = "parses a | b\nas a <union>";
const CELL = "parses a \\| b as a &lt;union&gt;";

function render(
	report: string,
	tests: Test[],
	extra: Record<string, unknown> = {},
): string[] {
	const markdown = generateMarkdown(readTemplate(report), {
		reportFormat: "CTRF",
		specVersion: "0.0.0",
		results: {
			tool: { name: "vitest" },
			summary: {
				tests: tests.length,
				passed: tests.length,
				failed: 0,
				skipped: 0,
				pending: 0,
				other: 0,
				start: 0,
				stop: 0,
			},
			tests,
		},
		insights: { extra },
	} as unknown as CTRFReport);
	return markdown.split("\n").map((line) => line.trim());
}

function makeTest(extra: Partial<Test> = {}): Test {
	return { name: NAME, status: "passed", duration: 12, ...extra };
}

describe("names with a pipe or a line break in tables", () => {
	it("stay in their cell of the test table", () => {
		expect(render(BuiltInReports.TestTable, [makeTest()])).toContain(
			`| ${CELL} | ✅ |  | 12ms |`,
		);
	});

	it("stay in their cell of the skipped table", () => {
		expect(
			render(BuiltInReports.SkippedTable, [makeTest({ status: "skipped" })]),
		).toContain(`|       ${CELL} | skipped ⏭️ |`);
	});

	it("stay in their cell of the flaky table", () => {
		expect(
			render(BuiltInReports.FlakyTable, [
				makeTest({ flaky: true, retries: 2 }),
			]),
		).toContain(`| ${CELL} | 2 |`);
	});

	it("stay in their cell of the fail rate and flaky rate tables", () => {
		const test = makeTest({
			insights: {
				failRate: { current: 0.5 },
				flakyRate: { current: 0.5 },
				extra: {
					totalResults: 4,
					totalResultsPassed: 2,
					totalResultsFailed: 2,
					totalAttemptsFlaky: 2,
				},
			},
		} as unknown as Partial<Test>);
		expect(render(BuiltInReports.FailRateTable, [test])).toContain(
			`| ${CELL} | 4 | 2 | 2 | **50.00** |`,
		);
		expect(render(BuiltInReports.FlakyRateTable, [test])).toContain(
			`| ${CELL} | 2 | 6 | **50.00** |`,
		);
	});

	it("stay in their cell of the slowest table", () => {
		expect(
			render(BuiltInReports.SlowestTable, [], {
				slowestTests: [
					{
						name: NAME,
						totalResults: 3,
						averageTestDuration: 12,
						p95TestDuration: 20,
					},
				],
			}),
		).toContain(`| ${CELL} | 3 | 12ms | 20ms |`);
	});

	it("stay in their cell of the changed tests table, like suites", () => {
		expect(
			render(BuiltInReports.TestsChangedTable, [], {
				testsAdded: [{ name: NAME, suite: ["a|b.test.ts", "parser"] }],
				testsRemoved: [{ name: NAME }],
			}),
		).toEqual(
			expect.arrayContaining([
				`| ${CELL} | a\\|b.test.ts &gt; parser |`,
				`| ${CELL} | - |`,
			]),
		);
	});

	it("keep a backslash before a pipe", () => {
		expect(
			render(BuiltInReports.TestTable, [makeTest({ name: "matches a\\|b" })]),
		).toContain("| matches a\\\\\\|b | ✅ |  | 12ms |");
	});
});

describe("commit messages in the commit table", () => {
	it("show their first line in one cell", () => {
		context.payload = {
			before: "0000000000",
			after: "2222222222",
			compare: "https://github.com/compare",
			commits: [
				{
					id: "1111111111",
					url: "https://github.com/commit/1",
					message: "Accept a | b (#12)\n\nThe parser stopped at the pipe.",
					timestamp: "2026-12-26T10:00:00Z",
					committer: { username: "octocat" },
				},
			],
		};
		const lines = render(BuiltInReports.CommitTable, [makeTest()]);
		expect(lines.find((line) => line.includes("octocat"))).toMatch(
			/\| @octocat \| Accept a \\\| b \(#12\) \|$/,
		);
		expect(lines.join("\n")).not.toContain("The parser stopped");
	});
});
