import Handlebars from "handlebars";
import { registerAllHelpers } from "./helpers/index.js";
import { getAllGitHubContext } from "../github/context.js";
import { loadHelpers } from "handlebars-helpers-ctrf";
import type { CTRFReport } from "ctrf";

/**
 * Generates markdown content from a Handlebars template and provided data.
 *
 * @param templateSource - The source string of the Handlebars template.
 * @param data - The data to populate the template with.
 * @returns The generated markdown string.
 */
export function generateMarkdown(
	templateSource: string,
	report: CTRFReport,
): string {
	return compileTemplate(templateSource, report);
}

/**
 * Compiles a Markdown or HTML Handlebars template with the provided data.
 *
 * - Registers all necessary Handlebars helpers before compiling.
 * - Combines CTRF report data and GitHub context into a single context object.
 * - Uses the provided template source to generate markdown output.
 *
 * @param templateSource - The source string of the Handlebars template.
 * @param data - The `TemplateData` object containing the data for the template.
 * @returns The compiled string based on the template and data.
 */
export function compileTemplate(
	templateSource: string,
	data: CTRFReport,
	view: Record<string, unknown> = {},
): string {
	registerAllHelpers();
	loadHelpers(Handlebars);
	// when full ctrf library is compatible, use ctrf: data
	const context = {
		...view,
		ctrf: data.results,
		report: data,
		github: getAllGitHubContext(),
	};
	const template = Handlebars.compile(templateSource, {
		preventIndent: true,
	});

	return template(context);
}
