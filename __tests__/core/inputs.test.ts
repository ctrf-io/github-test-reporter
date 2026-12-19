import { vi, describe, it, expect, beforeEach } from "vitest";
import * as core from "@actions/core";
import { getBooleanInputAllowEmpty, getInputs } from "../../src/core/inputs.js";

vi.mock("@actions/core");

describe("getBooleanInputAllowEmpty", () => {
	const mockCore = vi.mocked(core);

	beforeEach(() => {
		vi.clearAllMocks();
	});

	it("returns false when input is empty", () => {
		mockCore.getInput.mockReturnValue("");

		expect(getBooleanInputAllowEmpty("pull-request")).toBe(false);
		expect(mockCore.getBooleanInput).not.toHaveBeenCalled();
	});

	it("uses getBooleanInput for nonempty values", () => {
		mockCore.getInput.mockReturnValue("true");
		mockCore.getBooleanInput.mockReturnValue(true);

		expect(getBooleanInputAllowEmpty("pull-request")).toBe(true);
		expect(mockCore.getBooleanInput).toHaveBeenCalledWith("pull-request");
	});

	it("returns false for explicit false values", () => {
		mockCore.getInput.mockReturnValue("false");
		mockCore.getBooleanInput.mockReturnValue(false);

		expect(getBooleanInputAllowEmpty("annotate")).toBe(false);
	});
});

describe("getInputs", () => {
	const mockCore = vi.mocked(core);

	beforeEach(() => {
		vi.clearAllMocks();
		mockCore.getInput.mockImplementation((name: string) => {
			if (name === "report-path") {
				return "report.json";
			}
			return "";
		});
		mockCore.getBooleanInput.mockReturnValue(false);
	});

	it("treats empty boolean inputs as false without calling getBooleanInput", () => {
		const inputs = getInputs();

		expect(inputs.pullRequest).toBe(false);
		expect(inputs.prArtifact).toBe(false);
		expect(inputs.prArtifactName).toBe("ctrf-test-report");
		expect(inputs.prArtifactFormat).toBe("markdown");
		expect(inputs.prArtifactTemplatePath).toBe("");
		expect(inputs.annotate).toBe(false);
		expect(mockCore.getBooleanInput).not.toHaveBeenCalled();
	});

	it("reads PR artifact settings independently of comments and Actions artifacts", () => {
		mockCore.getInput.mockImplementation((name: string) => {
			return (
				(
					{
						"report-path": "report.json",
						"pr-artifact": "true",
						"pr-artifact-name": "unit-tests",
					} as Record<string, string>
				)[name] || ""
			);
		});
		mockCore.getBooleanInput.mockImplementation(
			(name: string) => name === "pr-artifact",
		);
		const inputs = getInputs();
		expect(inputs.prArtifact).toBe(true);
		expect(inputs.prArtifactName).toBe("unit-tests");
		expect(inputs.pullRequest).toBe(false);
		expect(inputs.uploadArtifact).toBe(false);
	});

	it("defaults HTML to a separate artifact name and reads its custom template", () => {
		mockCore.getInput.mockImplementation(
			(name: string) =>
				(
					({
						"pr-artifact-format": "html",
						"pr-artifact-template-path": "report.html.hbs",
					}) as Record<string, string>
				)[name] || "",
		);
		const inputs = getInputs();
		expect(inputs.prArtifactName).toBe("ctrf-test-report-html");
		expect(inputs.prArtifactFormat).toBe("html");
		expect(inputs.prArtifactTemplatePath).toBe("report.html.hbs");
	});

	it("preserves an explicit artifact name for HTML", () => {
		mockCore.getInput.mockImplementation(
			(name: string) =>
				(
					({
						"pr-artifact-format": "html",
						"pr-artifact-name": "my-html-report",
					}) as Record<string, string>
				)[name] || "",
		);
		expect(getInputs().prArtifactName).toBe("my-html-report");
	});

	it("rejects unsupported artifact formats", () => {
		mockCore.getInput.mockImplementation((name: string) =>
			name === "pr-artifact-format" ? "pdf" : "",
		);
		expect(() => getInputs()).toThrow(
			'pr-artifact-format must be "markdown" or "html"',
		);
	});

	it("rejects an HTML template configured for Markdown artifacts", () => {
		mockCore.getInput.mockImplementation((name: string) =>
			name === "pr-artifact-template-path" ? "report.html" : "",
		);
		expect(() => getInputs()).toThrow("requires pr-artifact-format: html");
	});
});
