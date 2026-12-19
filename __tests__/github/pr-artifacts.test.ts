import { beforeEach, describe, expect, it, vi } from "vitest";
import * as core from "@actions/core";
import { context } from "@actions/github";
import type { CTRFReport } from "ctrf";
import type { Inputs } from "../../src/types/index.js";
import { createGitHubClient } from "../../src/client/github/client.js";
import { publishPRArtifact } from "../../src/client/github/pr-artifacts.js";
import { handleViewsAndComments } from "../../src/github/handler.js";
import { generateViews } from "../../src/github/core.js";
import { addCommentToIssue } from "../../src/client/github/index.js";
import { generateHtmlReport } from "../../src/reports/html.js";

vi.mock("@actions/core");
vi.mock("@actions/github", () => ({
	context: {
		repo: { owner: "owner", repo: "repo" },
		issue: { number: 42 },
		eventName: "pull_request",
		sha: "merge-sha-must-not-be-used",
		payload: {},
	},
}));
vi.mock("../../src/client/github/client.js", () => ({
	createGitHubClient: vi.fn(),
}));
vi.mock("../../src/github/core.js", () => ({ generateViews: vi.fn() }));
vi.mock("../../src/reports/html.js", () => ({ generateHtmlReport: vi.fn() }));
vi.mock("../../src/client/github/index.js", () => ({
	updateComment: vi.fn(),
	listComments: vi.fn().mockResolvedValue([]),
	addCommentToIssue: vi.fn(),
	deleteComment: vi.fn(),
}));

const request = vi.fn();
const headSha = "a".repeat(40);
const body =
	"### Tests\n\n| Passed | Failed |\n| --- | --- |\n| 2 | 1 |\n<details><summary>Failure</summary>\n\n```\nError: example\n```\n</details>";
const report = {
	results: { summary: { failed: 1 }, tests: [] },
} as unknown as CTRFReport;
const inputs = {
	prArtifact: true,
	prArtifactName: "unit-tests",
	summary: true,
} as Inputs;

beforeEach(() => {
	vi.clearAllMocks();
	request.mockReset().mockResolvedValue({ status: 201 });
	vi.mocked(generateHtmlReport)
		.mockReset()
		.mockReturnValue("<!doctype html><h1>HTML report</h1>");
	vi.mocked(createGitHubClient).mockResolvedValue({
		request,
	} as unknown as Awaited<ReturnType<typeof createGitHubClient>>);
	vi.mocked(core.summary.stringify).mockReturnValue(body);
	context.eventName = "pull_request";
	context.payload = { pull_request: { number: 42, head: { sha: headSha } } };
});

describe("PR artifact publication", () => {
	it("publishes HTML only to the artifact and keeps summaries and comments Markdown", async () => {
		await handleViewsAndComments(
			{ ...inputs, prArtifactFormat: "html", pullRequest: true },
			report,
		);
		expect(generateHtmlReport).toHaveBeenCalledWith(
			expect.objectContaining({ prArtifactFormat: "html" }),
			report,
		);
		expect(request.mock.calls[0][1]).toMatchObject({
			type: "embedded_html",
			body: "<!doctype html><h1>HTML report</h1>",
			commit_oid: headSha,
		});
		expect(core.setOutput).toHaveBeenCalledWith("summary", body);
		expect(addCommentToIssue).toHaveBeenCalledWith(
			"owner",
			"repo",
			42,
			expect.stringContaining(body),
		);
		expect(core.summary.addRaw).not.toHaveBeenCalledWith(
			expect.stringContaining("<!doctype html>"),
		);
		expect(core.summary.write).toHaveBeenCalledOnce();
	});

	it("renders HTML even if the Markdown summary is empty", async () => {
		vi.mocked(core.summary.stringify).mockReturnValue("");
		await handleViewsAndComments(
			{ ...inputs, prArtifactFormat: "html" },
			report,
		);
		expect(request.mock.calls[0][1].type).toBe("embedded_html");
	});

	it("does not render HTML on a passing run with on-fail-only", async () => {
		await handleViewsAndComments(
			{ ...inputs, prArtifactFormat: "html", onFailOnly: true },
			{
				...report,
				results: {
					...report.results,
					summary: { ...report.results.summary, failed: 0 },
				},
			},
		);
		expect(generateHtmlReport).not.toHaveBeenCalled();
		expect(request).not.toHaveBeenCalled();
	});

	it("warns on HTML template errors and continues other report destinations", async () => {
		vi.mocked(generateHtmlReport).mockImplementation(() => {
			throw new Error("Template not found");
		});
		await handleViewsAndComments(
			{ ...inputs, prArtifactFormat: "html" },
			report,
		);
		expect(request).not.toHaveBeenCalled();
		expect(core.warning).toHaveBeenCalledWith(
			expect.stringContaining("Template not found"),
		);
		expect(core.summary.write).toHaveBeenCalledOnce();
	});
	it.each(["pull_request", "pull_request_target"])(
		"publishes unchanged rendered Markdown on %s with the event head SHA",
		async (event) => {
			context.eventName = event;
			await handleViewsAndComments(inputs, report);
			expect(generateViews).toHaveBeenCalledWith(inputs, report);
			expect(request).toHaveBeenCalledExactlyOnceWith(
				"PUT /repos/{owner}/{repo}/pulls/{pull_number}/artifacts/{identifier}",
				{
					owner: "owner",
					repo: "repo",
					pull_number: 42,
					identifier: "unit-tests",
					type: "generic",
					body,
					commit_oid: headSha,
					headers: {
						accept: "application/vnd.github+json",
						"X-GitHub-Api-Version": "2026-03-10",
					},
				},
			);
			expect(core.setOutput).toHaveBeenCalledWith("summary", body);
			expect(core.summary.write).toHaveBeenCalledOnce();
			expect(addCommentToIssue).not.toHaveBeenCalled();
		},
	);

	it("can publish alongside a PR comment without a job summary", async () => {
		await handleViewsAndComments(
			{ ...inputs, pullRequest: true, summary: false },
			report,
		);
		expect(request).toHaveBeenCalledOnce();
		expect(addCommentToIssue).toHaveBeenCalledWith(
			"owner",
			"repo",
			42,
			expect.stringContaining(body),
		);
		expect(core.summary.write).not.toHaveBeenCalled();
	});

	it("does not publish unless enabled", async () => {
		await handleViewsAndComments({ ...inputs, prArtifact: false }, report);
		expect(request).not.toHaveBeenCalled();
	});

	it.each(["push", "workflow_run", "workflow_dispatch"])(
		"skips %s rather than guessing a PR or commit",
		async (event) => {
			context.eventName = event;
			await handleViewsAndComments(inputs, report);
			expect(request).not.toHaveBeenCalled();
			expect(core.info).toHaveBeenCalledWith(
				expect.stringContaining("Skipping PR artifact"),
			);
		},
	);

	it("skips passing runs with on-fail-only", async () => {
		await handleViewsAndComments(
			{ ...inputs, onFailOnly: true },
			{
				...report,
				results: {
					...report.results,
					summary: { ...report.results.summary, failed: 0 },
				},
			},
		);
		expect(request).not.toHaveBeenCalled();
	});

	it("publishes failing runs with on-fail-only", async () => {
		await handleViewsAndComments({ ...inputs, onFailOnly: true }, report);
		expect(request).toHaveBeenCalledOnce();
	});

	it.each([
		{},
		{ pull_request: { number: 42 } },
		{ pull_request: { head: { sha: headSha } } },
	])("warns and skips incomplete PR payloads: %j", async (payload) => {
		context.payload = payload;
		await handleViewsAndComments(inputs, report);
		expect(request).not.toHaveBeenCalled();
		expect(core.warning).toHaveBeenCalledWith(
			expect.stringContaining("missing pull request"),
		);
	});

	it("does not replace a report with an empty body", async () => {
		vi.mocked(core.summary.stringify).mockReturnValue("  \n");
		await handleViewsAndComments(inputs, report);
		expect(request).not.toHaveBeenCalled();
	});

	it.each([201, 200])(
		"uses the same named upsert for create/update (%s)",
		async (status) => {
			request.mockResolvedValue({ status });
			await publishPRArtifact("owner", "repo", 42, "unit-tests", body, headSha);
			expect(request.mock.calls[0][1].identifier).toBe("unit-tests");
			expect(request.mock.calls[0][1].body).toBe(body);
		},
	);

	it.each([403, 404, 422, 503])(
		"warns on API failure %s and still writes the job summary",
		async (status) => {
			request.mockRejectedValue(
				Object.assign(new Error(`API ${status}`), { status }),
			);
			await expect(
				handleViewsAndComments(inputs, report),
			).resolves.toBeUndefined();
			expect(core.warning).toHaveBeenCalledWith(
				expect.stringContaining(`Failed to publish PR artifact: API ${status}`),
			);
			expect(core.summary.write).toHaveBeenCalledOnce();
		},
	);
});
