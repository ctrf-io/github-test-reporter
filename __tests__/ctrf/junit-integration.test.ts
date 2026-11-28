import { vi, describe, it, expect, beforeEach } from "vitest";
import { convertJUnitToCTRFReport } from "junit-to-ctrf";
import type { CTRFReport } from "ctrf";
import { prepareReport } from "../../src/ctrf/report-preparation.js";
import { readCtrfReports } from "../../src/utils/index.js";
import type { GitHubContext, Inputs } from "../../src/types/index.js";
import type {
	IntegrationsConfig,
	JUnitConfig,
} from "../../src/types/integrations.js";

vi.mock("@actions/core");
vi.mock("../../src/utils/index.js", async (importOriginal) => ({
	...(await importOriginal<typeof import("../../src/utils/index.js")>()),
	readCtrfReports: vi.fn(),
}));

const githubContext = {
	job: "unit-tests",
	run_number: 7,
	run_id: 123,
	build_url: "https://github.com/owner/repo/actions/runs/123#summary",
	ref: "refs/heads/main",
	sha: "abc123",
	repoName: "repo",
	repository: { html_url: "https://github.com/owner/repo" },
} as GitHubContext;

function createInputs(integrationsConfig: IntegrationsConfig): Inputs {
	return {
		ctrfPath: "reports/*.xml",
		integrationsConfig,
	} as Inputs;
}

function createReport(environment?: CTRFReport["results"]["environment"]) {
	return {
		reportFormat: "CTRF",
		specVersion: "0.0.0",
		results: {
			tool: { name: "junit-to-ctrf" },
			summary: {
				tests: 0,
				passed: 0,
				failed: 0,
				skipped: 0,
				pending: 0,
				other: 0,
				start: 0,
				stop: 0,
			},
			tests: [],
			environment,
		},
	} as CTRFReport;
}

describe("prepareReport with the junit-to-ctrf integration", () => {
	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("should pass the integration options to the converter", async () => {
		await prepareReport(
			createInputs({
				"junit-to-ctrf": {
					enabled: true,
					action: "convert",
					options: {
						output: "./ctrf-reports/ctrf-report.json",
						toolname: "surefire",
						useSuiteName: true,
						env: {
							appName: "my-app",
							buildUrl: "https://ci.example.com/job?id=1",
						},
					},
				},
			}),
			githubContext,
		);

		expect(convertJUnitToCTRFReport).toHaveBeenCalledWith("reports/*.xml", {
			outputPath: "./ctrf-reports/ctrf-report.json",
			toolName: "surefire",
			useSuiteName: true,
			envProps: ["appName=my-app", "buildUrl=https://ci.example.com/job?id=1"],
		});
	});

	it("should convert with default options when none are set", async () => {
		await prepareReport(
			createInputs({ "junit-to-ctrf": { enabled: true, action: "convert" } }),
			githubContext,
		);

		expect(convertJUnitToCTRFReport).toHaveBeenCalledWith("reports/*.xml", {});
	});

	it("should keep env values from the config when adding run details", async () => {
		vi.mocked(convertJUnitToCTRFReport).mockResolvedValueOnce(
			createReport({
				appName: "my-app",
				buildUrl: "https://ci.example.com/job?id=1",
			}),
		);

		const report = await prepareReport(
			createInputs({
				"junit-to-ctrf": {
					enabled: true,
					action: "convert",
					options: {
						env: {
							appName: "my-app",
							buildUrl: "https://ci.example.com/job?id=1",
						},
					},
				},
			}),
			githubContext,
		);

		expect(report.results.environment).toMatchObject({
			appName: "my-app",
			buildUrl: "https://ci.example.com/job?id=1",
			buildName: "unit-tests",
			buildNumber: 7,
		});
	});

	it("should read CTRF reports instead when the integration is disabled", async () => {
		vi.mocked(readCtrfReports).mockReturnValueOnce(createReport());

		await prepareReport(
			createInputs({ "junit-to-ctrf": { enabled: false, action: "convert" } }),
			githubContext,
		);

		expect(convertJUnitToCTRFReport).not.toHaveBeenCalled();
		expect(readCtrfReports).toHaveBeenCalledWith("reports/*.xml", undefined);
	});

	it("should still convert when enabled is not set", async () => {
		await prepareReport(
			createInputs({
				"junit-to-ctrf": { action: "convert" } as JUnitConfig,
			}),
			githubContext,
		);

		expect(convertJUnitToCTRFReport).toHaveBeenCalledTimes(1);
	});
});
