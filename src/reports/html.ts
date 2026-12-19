import { readFileSync, realpathSync, statSync } from "node:fs";
import { isAbsolute, relative, resolve, sep } from "node:path";
import type { CTRFReport } from "ctrf";
import type { Inputs } from "../types/index.js";
import { compileTemplate } from "../handlebars/core.js";
import { BuiltInReports } from "./core.js";

type Test = CTRFReport["results"]["tests"][number];
type Attachment = NonNullable<Test["attachments"]>[number];
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 8 * 1024 * 1024;
const filenameOrder = new Intl.Collator("en", {
	numeric: true,
	sensitivity: "base",
});

function durationLabel(value: number | undefined): string {
	if (value === undefined || !Number.isFinite(value) || value < 0)
		return "Not recorded";
	if (value < 1000) return `${Math.round(value)}ms`;
	if (value < 60000) return `${(value / 1000).toFixed(1)}s`;
	const seconds = Math.round(value / 1000);
	return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

function percentage(count: number, total: number): string {
	return total ? `${Number(((count / total) * 100).toFixed(2))}%` : "—";
}

// Explicit arcs give each slice its own pointer target, even in script-free previews.
const DONUT_RADIUS = 51;
function donutArc(start: number, end: number): string {
	const point = (turn: number) => {
		const angle = turn * 2 * Math.PI;
		return `${60 + DONUT_RADIUS * Math.sin(angle)} ${60 - DONUT_RADIUS * Math.cos(angle)}`;
	};
	const r = DONUT_RADIUS;
	if (end - start >= 1)
		return `M 60 ${60 - r} A ${r} ${r} 0 0 1 60 ${60 + r} A ${r} ${r} 0 0 1 60 ${60 - r}`;
	return `M ${point(start)} A ${r} ${r} 0 ${end - start > 0.5 ? 1 : 0} 1 ${point(end)}`;
}

function imageType(bytes: Buffer): string | undefined {
	if (
		bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
	)
		return "image/png";
	if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
		return "image/jpeg";
	if (/^GIF8[79]a$/.test(bytes.subarray(0, 6).toString("ascii")))
		return "image/gif";
	if (
		bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
		bytes.subarray(8, 12).toString("ascii") === "WEBP"
	)
		return "image/webp";
	return undefined;
}

/** Embed only bounded raster images, with no network requests or paths outside the workspace. */
function screenshots() {
	let total = 0;
	return (attachments: Attachment[] | undefined) =>
		(attachments || [])
			.filter((attachment) => attachment.contentType?.startsWith("image/"))
			.map((attachment) => {
				const result: { name: string; src?: string; reason?: string } = {
					name: attachment.name || "Screenshot",
					reason: "Unsupported image format",
				};
				try {
					let bytes: Buffer;
					if (attachment.path.startsWith("data:")) {
						if (attachment.path.length > (MAX_IMAGE_BYTES * 4) / 3 + 100)
							return { ...result, reason: "Image exceeds 2 MiB limit" };
						const match = attachment.path.match(
							/^data:image\/(?:png|jpeg|gif|webp);base64,([A-Za-z0-9+/]+={0,2})$/i,
						);
						if (!match) return result;
						bytes = Buffer.from(match[1], "base64");
					} else {
						if (
							!isAbsolute(attachment.path) &&
							/^[a-z][a-z0-9+.-]*:/i.test(attachment.path)
						)
							return { ...result, reason: "Remote images are not embedded" };
						const workspace = realpathSync(
							process.env.GITHUB_WORKSPACE || process.cwd(),
						);
						const path = realpathSync(resolve(workspace, attachment.path));
						const fromWorkspace = relative(workspace, path);
						if (
							isAbsolute(fromWorkspace) ||
							fromWorkspace === ".." ||
							fromWorkspace.startsWith(`..${sep}`)
						)
							return { ...result, reason: "Image is outside the workspace" };
						const stat = statSync(path);
						if (!stat.isFile())
							return { ...result, reason: "Attachment is not a file" };
						if (stat.size > MAX_IMAGE_BYTES)
							return { ...result, reason: "Image exceeds 2 MiB limit" };
						bytes = readFileSync(path);
					}
					const type = imageType(bytes);
					if (!type) return result;
					if (bytes.length > MAX_IMAGE_BYTES)
						return { ...result, reason: "Image exceeds 2 MiB limit" };
					if (total + bytes.length > MAX_TOTAL_IMAGE_BYTES)
						return {
							...result,
							reason: "Report image budget of 8 MiB reached",
						};
					total += bytes.length;
					result.src = `data:${type};base64,${bytes.toString("base64")}`;
				} catch {
					result.reason = "File missing or unreadable";
				}
				return result;
			});
}

function assertions(failures: Test["assertionFailures"]) {
	const display = (value: unknown) =>
		value === "" ? '"" (empty string)' : String(value);
	return (failures || []).map((failure) => ({
		...failure,
		hasExpected: failure.expected !== undefined,
		hasActual: failure.actual !== undefined,
		expectedText: display(failure.expected),
		actualText: display(failure.actual),
	}));
}

/** Render a complete document independently of the Markdown summary buffer. */
export function generateHtmlReport(inputs: Inputs, report: CTRFReport): string {
	const template = readFileSync(
		inputs.prArtifactTemplatePath || BuiltInReports.Html,
		"utf8",
	);
	if (inputs.prArtifactTemplatePath) return compileTemplate(template, report);
	const priority = (test: Test): number =>
		test.status === "failed" ? 0 : test.flaky ? 1 : 2;
	const { start, stop } = report.results.summary;
	const duration =
		Number.isFinite(start) &&
		Number.isFinite(stop) &&
		start > 0 &&
		stop >= start
			? stop - start
			: report.results.summary.duration;
	const embed = screenshots();
	const summary = report.results.summary;
	const counts = (["passed", "failed", "skipped", "pending", "other"] as const)
		.map((status) => ({ status, count: summary[status] }))
		.filter(({ count }) => Number.isFinite(count) && count > 0);
	const outcomes = counts.reduce((sum, { count }) => sum + count, 0);
	const passed = counts.find(({ status }) => status === "passed")?.count ?? 0;
	let offset = 0;
	const segments = counts.map(({ status, count }) => {
		const share = count / outcomes;
		const inset = counts.length > 1 ? Math.min(0.007, share / 8) : 0;
		const path = donutArc(offset + inset, offset + share - inset);
		offset += share;
		return { status, count, percent: percentage(count, outcomes), path };
	});
	const tests = report.results.tests
		.map((test) => ({
			test,
			priority: priority(test),
			filename: test.filePath?.split(/[\\/]/).at(-1) || "",
		}))
		.sort(
			(a, b) =>
				a.priority - b.priority ||
				Number(!a.filename) - Number(!b.filename) ||
				filenameOrder.compare(a.filename, b.filename),
		)
		.map(({ test, priority, filename }) => {
			const suite = Array.isArray(test.suite)
				? test.suite.join(" › ")
				: typeof test.suite === "string"
					? test.suite
					: "";
			const images = embed(test.attachments);
			return {
				...test,
				priority,
				filename,
				suiteLabel: suite,
				fileGroup: test.filePath || "No file recorded",
				suiteGroup: suite || "No suite recorded",
				durationLabel: durationLabel(test.duration),
				hasDetails: Boolean(
					test.filePath ||
						suite ||
						test.description ||
						test.message ||
						test.trace ||
						test.snippet ||
						test.assertionFailures?.length ||
						test.retries ||
						test.retryAttempts?.length ||
						images.length,
				),
				screenshots: images,
				assertionFailures: assertions(test.assertionFailures),
				retryAttempts: (test.retryAttempts || []).map((attempt) => ({
					...attempt,
					assertionFailures: assertions(attempt.assertionFailures),
					durationLabel: durationLabel(attempt.duration),
					screenshots: embed(attempt.attachments),
				})),
			};
		});
	return compileTemplate(template, report, {
		htmlReport: {
			runPassed: passed > 0 && !summary.pending && !summary.other,
			tests,
			segments,
			radius: DONUT_RADIUS,
			passRate: percentage(passed, outcomes),
			duration: duration === undefined ? "" : durationLabel(duration),
		},
	});
}
