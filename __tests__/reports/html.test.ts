import {
	readFileSync,
	mkdtempSync,
	writeFileSync,
	rmSync,
	mkdirSync,
	symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { CTRFReport } from "ctrf";
import type { Inputs } from "../../src/types/index.js";
import { generateHtmlReport } from "../../src/reports/html.js";
import { getAllGitHubContext } from "../../src/github/context.js";

vi.mock("../../src/github/context.js", () => ({
	getAllGitHubContext: vi.fn(() => ({
		repoName: "test-repo",
		repository: { fullName: "owner/test-repo" },
	})),
}));
const report = JSON.parse(
	readFileSync("ctrf-reports/pr-artifact/ctrf-report.json", "utf8"),
) as CTRFReport;

describe("HTML artifact templates", () => {
	it("renders a complete default HTML report from CTRF data", () => {
		const html = generateHtmlReport({} as Inputs, report);
		expect(html.startsWith("<!doctype html>")).toBe(true);
		expect(html).toContain("<style>");
		expect(html).toContain("<h1>Test results</h1>");
		expect(html).toContain('class="outcome failed">Failed</span>');
		for (const test of report.results.tests) expect(html).toContain(test.name);
		expect(html).toContain("<span>Tests</span><strong>4</strong>");
		expect(html).toContain("<span>Other</span><strong>0</strong>");
		expect(html).toContain("<span>Flaky</span><strong>1</strong>");
		expect(html).toContain('<summary class="case-columns">');
		expect(html).toContain("<span>1.0s</span>");
		expect(html).toContain('class="duration">0ms</span>');
	});

	it("uses the workflow name and run identifiers in the overview", () => {
		vi.mocked(getAllGitHubContext, {
			partial: true,
			deep: true,
		}).mockReturnValueOnce({
			workflow: "Checkout <linux>",
			pullRequestNumber: 12,
			runNumber: 34,
			buildUrl: "https://github.example/owner/repo/actions/runs/44",
			pullRequest: {
				title: "Verify <checkout>",
				htmlUrl: "https://github.example/owner/repo/pull/12",
			},
		});
		const html = generateHtmlReport({} as Inputs, report);
		expect(html).toContain("<h1>Checkout &lt;linux&gt;</h1>");
		expect(html).toContain("<title>Checkout &lt;linux&gt;</title>");
		expect(html).toContain('<p class="run-reference">PR #12 · Run #34</p>');
		expect(html).not.toContain("https://github.example/owner/repo");
		expect(html).not.toContain("Verify &lt;checkout&gt;");
	});

	it("shows only the run number outside pull requests", () => {
		vi.mocked(getAllGitHubContext, { partial: true }).mockReturnValueOnce({
			workflow: "CI",
			runNumber: 34,
		});
		const html = generateHtmlReport({} as Inputs, report);
		expect(html).toContain('<p class="run-reference">Run #34</p>');
	});

	it("shows pass share and charts all recorded outcomes", () => {
		const html = generateHtmlReport({} as Inputs, report);
		expect(html).toContain("<strong>50%</strong><span>passed</span>");
		expect(html.match(/class="donut-segment \w+"/g)).toEqual([
			'class="donut-segment passed"',
			'class="donut-segment failed"',
			'class="donut-segment skipped"',
		]);
		expect(html).toContain(
			'tabindex="0" role="img" aria-label="2 passed (50%)"',
		);
		expect(html).toContain('aria-label="1 failed (25%)"');
		expect(html).toContain('aria-label="1 skipped (25%)"');
		expect(html).toContain('class="segment-percent">25%</tspan>');
		expect(html).toContain('class="segment-count">1 failed</tspan>');
	});

	it("charts a single outcome as a complete ring", () => {
		const single = structuredClone(report);
		Object.assign(single.results.summary, { tests: 2, failed: 0, skipped: 0 });
		single.results.tests = single.results.tests.filter(
			({ status }) => status === "passed",
		);
		const html = generateHtmlReport({} as Inputs, single);
		expect(html).toContain('class="outcome passed">Passed</span>');
		expect(html).toContain('aria-label="2 passed (100%)"');
		expect(
			html
				.match(/<path class="donut-segment passed" d="([^"]+)"/)?.[1]
				?.match(/ A /g),
		).toHaveLength(2);
	});

	it("prioritizes failures and flakiness without mutating the source report", () => {
		const before = JSON.stringify(report);
		const html = generateHtmlReport({} as Inputs, report);
		expect(html.indexOf("shows a sample failure")).toBeLessThan(
			html.indexOf("recovers after a retry"),
		);
		expect(html.indexOf("recovers after a retry")).toBeLessThan(
			html.indexOf("renders a Markdown summary"),
		);
		expect(html).not.toContain("<span>Pending</span>");
		expect(html).toContain("1 retry");
		expect(html).not.toContain("retry/retries");
		expect(html).not.toContain("<details open");
		expect(JSON.stringify(report)).toBe(before);
	});

	it("prefixes rows with just the filename and sorts within each priority tier", () => {
		const sample = structuredClone(report);
		const cases: Array<[string, "failed" | "passed", string?, boolean?]> = [
			["pass without file", "passed"],
			["pass Z", "passed", "suite/Z.spec.ts"],
			["flaky Z", "passed", "suite/Z.spec.ts", true],
			["failure Z", "failed", "suite/Z.spec.ts"],
			["pass A", "passed", "nested/A.spec.ts"],
			["flaky A", "passed", "nested/A.spec.ts", true],
			["failure A", "failed", String.raw`C:\tests\A.spec.ts`],
		];
		sample.results.tests = cases.map(([name, status, filePath, flaky]) => ({
			name,
			status,
			filePath,
			flaky,
			duration: 0,
		}));
		const html = generateHtmlReport({} as Inputs, sample);
		const names = [
			...html.matchAll(/<strong class="test-name">(.*?)<\/strong>/g),
		].map(([, name]) => name.replace(/<\/?span[^>]*>/g, ""));
		expect(names).toEqual([
			"A.spec.ts &gt; failure A",
			"Z.spec.ts &gt; failure Z",
			"A.spec.ts &gt; flaky A",
			"Z.spec.ts &gt; flaky Z",
			"A.spec.ts &gt; pass A",
			"Z.spec.ts &gt; pass Z",
			"pass without file",
		]);
		expect(html).toContain(
			String.raw`<strong>File:</strong> C:\tests\A.spec.ts`,
		);
	});

	it("shows nonzero pending and other counts without claiming all tests passed", () => {
		const pending = structuredClone(report);
		pending.results.summary.pending = 2;
		pending.results.summary.other = 1;
		pending.results.summary.failed = 0;
		pending.results.summary.tests = 6;
		const html = generateHtmlReport({} as Inputs, pending);
		expect(html).toContain("<span>Pending</span><strong>2</strong>");
		expect(html).toContain("<span>Other</span><strong>1</strong>");
		expect(html).toContain('class="donut-segment pending"');
		expect(html).toContain('class="donut-segment other"');
		expect(html).toContain('aria-label="1 other (16.67%)"');
		expect(html).toContain("<strong>33.33%</strong><span>passed</span>");
		expect(html).toContain('class="outcome other">No failures</span>');
		expect(html).not.toContain('class="outcome passed"');
	});

	it("escapes untrusted test names, messages and traces", () => {
		const unsafe = structuredClone(report);
		unsafe.results.tests[0].name = "<script>alert(1)</script>";
		unsafe.results.tests[0].message = '</pre><img src=x onerror="alert(2)">';
		unsafe.results.tests[0].trace =
			'<iframe src="https://example.com"></iframe>';
		const html = generateHtmlReport({} as Inputs, unsafe);
		expect(html).not.toContain("<script>");
		expect(html).not.toContain("<img");
		expect(html).not.toContain("<iframe");
		expect(html).toContain("&lt;script&gt;");
		expect(html).toContain("&lt;/pre&gt;&lt;img");
	});

	it("renders empty results", () => {
		const empty = structuredClone(report);
		empty.results.tests = [];
		Object.assign(empty.results.summary, {
			tests: 0,
			passed: 0,
			failed: 0,
			skipped: 0,
		});
		const html = generateHtmlReport({} as Inputs, empty);
		expect(html).toContain("No tests recorded.");
		expect(html).toContain("<strong>—</strong><span>passed</span>");
		expect(html).toContain("<span>Flaky</span><strong>0</strong>");
		expect(html).not.toContain('class="donut-segment ');
	});

	it("renders retry history and structured assertions without injecting their contents", () => {
		const withDetails = structuredClone(report);
		withDetails.results.tests[0].assertionFailures = [
			{
				message: "<unsafe assertion>",
				expected: "200",
				actual: "503",
				trace: "<unsafe trace>",
			},
		];
		const retry = withDetails.results.tests.find(
			(test) => test.retryAttempts?.length,
		)?.retryAttempts?.[0];
		if (!retry) throw new Error("Retry fixture required");
		retry.assertionFailures = [{ expected: "Retry expectation" }];
		const html = generateHtmlReport({} as Inputs, withDetails);
		expect(html).toContain("Earlier attempts (1)");
		expect(html).toContain("Attempt 1");
		expect(html).toContain(
			"Sample transient failure before a successful retry.",
		);
		expect(html).toContain("Assertion failures (1)");
		expect(html).toContain("&lt;unsafe assertion&gt;");
		expect(html).toContain("&lt;unsafe trace&gt;");
		expect(html).toContain("Expected</p><pre>200</pre>");
		expect(html).toContain("Expected</p><pre>Retry expectation</pre>");
	});

	it("preserves empty and false-like assertion values on results and retries", () => {
		const sample = structuredClone(report);
		const values = [
			{ expected: "", actual: "0" },
			{ expected: 0, actual: false },
		];
		sample.results.tests[0].assertionFailures =
			values as unknown as NonNullable<
				(typeof sample.results.tests)[0]["assertionFailures"]
			>;
		const retry = sample.results.tests.find(
			(test) => test.retryAttempts?.length,
		)?.retryAttempts?.[0];
		if (!retry) throw new Error("Retry fixture required");
		retry.assertionFailures = [{ expected: "", actual: "false" }];
		const html = generateHtmlReport({} as Inputs, sample);
		expect(html).toContain(
			"Expected</p><pre>&quot;&quot; (empty string)</pre>",
		);
		expect(html).toContain("Expected</p><pre>0</pre>");
		expect(html).toContain("Actual</p><pre>false</pre>");
		expect(html.match(/&quot;&quot; \(empty string\)/g)).toHaveLength(2);
	});

	it("embeds PNG data URLs on current and earlier attempts", () => {
		const image =
			"data:image/png;base64," +
			Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).toString("base64");
		const withImages = structuredClone(report);
		withImages.results.tests[0].attachments = [
			{ name: "<screenshot>", contentType: "image/png", path: image },
		];
		const retry = withImages.results.tests.find(
			(test) => test.retryAttempts?.length,
		)?.retryAttempts?.[0];
		if (!retry) throw new Error("Retry fixture required");
		retry.attachments = [
			{ name: "Retry screenshot", contentType: "image/png", path: image },
		];
		const html = generateHtmlReport({} as Inputs, withImages);
		expect(html).toContain('src="data:image/png;base64,');
		expect(html).toContain('alt="&lt;screenshot&gt;"');
		expect(html).toContain('alt="Retry screenshot"');
	});

	it("embeds workspace images but rejects symlinks outside it and oversized files", () => {
		const directory = mkdtempSync(join(tmpdir(), "ctrf-html-images-"));
		try {
			const workspace = join(directory, "workspace");
			mkdirSync(workspace);
			vi.stubEnv("GITHUB_WORKSPACE", workspace);
			const bytes = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
			writeFileSync(join(workspace, "safe.png"), bytes);
			writeFileSync(join(directory, "outside.png"), bytes);
			if (process.platform !== "win32") {
				symlinkSync(
					join(directory, "outside.png"),
					join(workspace, "escape.png"),
				);
			}
			writeFileSync(
				join(workspace, "large.png"),
				Buffer.alloc(2 * 1024 * 1024 + 1),
			);
			const withImages = structuredClone(report);
			withImages.results.tests[0].attachments = [
				"safe.png",
				"escape.png",
				"large.png",
				"../outside.png",
			].map((path) => ({ name: path, contentType: "image/png", path }));
			const html = generateHtmlReport({} as Inputs, withImages);
			expect(html).toContain('alt="safe.png"');
			expect(html).not.toContain('alt="escape.png"');
			expect(html).not.toContain('alt="large.png"');
			expect(html).toContain("escape.png — image not embedded");
			expect(html).toContain(
				"large.png — image not embedded: Image exceeds 2 MiB limit",
			);
			expect(html).toContain(
				"../outside.png — image not embedded: Image is outside the workspace",
			);
		} finally {
			vi.unstubAllEnvs();
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("does not fetch remote screenshots or insert SVG/HTML data URLs", () => {
		const withImages = structuredClone(report);
		withImages.results.tests[0].attachments = [
			{
				name: "remote",
				contentType: "image/png",
				path: "https://example.com/private.png",
			},
			{
				name: "svg",
				contentType: "image/svg+xml",
				path: 'data:image/svg+xml,<svg onload="alert(1)"></svg>',
			},
			{
				name: "html",
				contentType: "image/png",
				path: "data:text/html,<script>alert(1)</script>",
			},
		];
		const html = generateHtmlReport({} as Inputs, withImages);
		expect(html).not.toContain("<img");
		expect(html).not.toContain("https://example.com/private.png");
		expect(html).not.toContain("data:image/svg+xml");
		expect(html).not.toContain("<script>alert(1)</script>");
		expect(html).toContain(
			"remote — image not embedded: Remote images are not embedded",
		);
	});

	it("bounds the total embedded screenshot payload across test attachments", () => {
		const bytes = Buffer.alloc(1024 * 1024);
		Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(bytes);
		const path = `data:image/png;base64,${bytes.toString("base64")}`;
		const withImages = structuredClone(report);
		withImages.results.tests[0].attachments = Array.from(
			{ length: 9 },
			(_, i) => ({
				name: `Screenshot ${i + 1}`,
				contentType: "image/png",
				path,
			}),
		);
		const html = generateHtmlReport({} as Inputs, withImages);
		expect(html.match(/<img /g)).toHaveLength(8);
		expect(html).toContain(
			"Screenshot 9 — image not embedded: Report image budget of 8 MiB reached",
		);
	});

	it("supports a custom HTML file with the same context, helpers and escaping", () => {
		const directory = mkdtempSync(join(tmpdir(), "ctrf-html-template-"));
		try {
			const path = join(directory, "report.html");
			writeFileSync(
				path,
				"<!doctype html><h1>{{github.repoName}}</h1><p>{{report.specVersion}}: {{ctrf.summary.tests}} tests</p><p>{{#if (eq ctrf.summary.failed 1)}}One failure{{/if}}</p><p>{{ctrf.tests.[0].name}}</p>",
			);
			const custom = structuredClone(report);
			custom.results.tests[0].name = "<unsafe>";
			const html = generateHtmlReport(
				{ prArtifactTemplatePath: path } as Inputs,
				custom,
			);
			expect(html).toContain("<h1>test-repo</h1>");
			expect(html).toContain("0.3.0: 4 tests");
			expect(html).toContain("One failure");
			expect(html).toContain("&lt;unsafe&gt;");
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});

	it("reports missing custom template files", () => {
		expect(() =>
			generateHtmlReport(
				{ prArtifactTemplatePath: "/missing-ctrf-template.html.hbs" } as Inputs,
				report,
			),
		).toThrow();
	});
});
