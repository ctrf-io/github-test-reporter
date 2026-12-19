import * as core from "@actions/core";
import { context } from "@actions/github";
import type { CTRFReport } from "ctrf";
import type { Inputs } from "../types/index.js";
import { publishPRArtifact } from "../client/github/pr-artifacts.js";
import { generateHtmlReport } from "../reports/html.js";

/** Publish the Markdown summary or render HTML specifically for the artifact. */
export async function postPRArtifact(
	inputs: Inputs,
	report: CTRFReport,
	body: string,
): Promise<void> {
	if (
		context.eventName !== "pull_request" &&
		context.eventName !== "pull_request_target"
	) {
		core.info(
			"Skipping PR artifact: requires a pull_request or pull_request_target event.",
		);
		return;
	}
	if (inputs.onFailOnly && !(report.results.summary.failed > 0)) {
		return;
	}
	const pr = context.payload.pull_request;
	const headSha = pr?.head?.sha;
	if (!pr?.number || !headSha) {
		core.warning(
			"Skipping PR artifact: missing pull request number or head SHA.",
		);
		return;
	}
	try {
		const isHtml = inputs.prArtifactFormat === "html";
		const artifactBody = isHtml ? generateHtmlReport(inputs, report) : body;
		if (!artifactBody.trim()) {
			core.warning("Skipping PR artifact: missing report content.");
			return;
		}
		await publishPRArtifact(
			context.repo.owner,
			context.repo.repo,
			pr.number,
			inputs.prArtifactName,
			artifactBody,
			headSha,
			isHtml ? "embedded_html" : "generic",
		);
		core.info(`Published PR artifact: ${inputs.prArtifactName}`);
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		core.warning(
			`Failed to publish PR artifact: ${message}. Requires GitHub.com PR artifacts public preview and pull-requests: write. Fork pull_request tokens may be read-only.`,
		);
	}
}
