import fs from "node:fs";
import path from "node:path";
import type { CTRFReport } from "ctrf";
import { glob } from "glob";
import type { LegacyCTRFReport } from "../../../adapter/legacy-types.js";
import { normalizeLegacyReport } from "../../../adapter/normalize.js";

/**
 * Reads a single CTRF report file from a specified path.
 *
 * @param filePath Path to the JSON file containing the CTRF report.
 * @returns The parsed `CtrfReport` object.
 * @throws If the file does not exist, is not a valid JSON, or does not conform to the `CtrfReport` structure.
 */
export function readReportFromFile(filePath: string): CTRFReport {
	if (!fs.existsSync(filePath)) {
		throw new Error(`JSON file not found: ${filePath}`);
	}
	const resolvedPath = path.resolve(filePath);

	if (!fs.existsSync(resolvedPath)) {
		throw new Error(`The file '${resolvedPath}' does not exist.`);
	}

	try {
		const content = fs.readFileSync(resolvedPath, "utf8");

		const parsed = JSON.parse(content);

		if (!isCtrfReport(parsed)) {
			throw new Error(`The file '${resolvedPath}' is not a valid CTRF report.`);
		}

		return normalizeLegacyReport(parsed as LegacyCTRFReport);
	} catch (error) {
		const errorMessage = (error as Error).message || "Unknown error";
		throw new Error(
			`Failed to read or parse the file '${resolvedPath}': ${errorMessage}`,
		);
	}
}

/**
 * Reads all CTRF report files from a given directory.
 *
 * @param directoryPath Path to the directory containing JSON files.
 * @returns An array of parsed `CtrfReport` objects.
 * @throws If the directory does not exist or no valid CTRF reports are found.
 */
export function readReportsFromDirectory(directoryPath: string): CTRFReport[] {
	directoryPath = path.resolve(directoryPath);

	if (!fs.existsSync(directoryPath)) {
		throw new Error(`The directory '${directoryPath}' does not exist.`);
	}

	const files = fs.readdirSync(directoryPath);

	const reports: CTRFReport[] = files
		.filter((file) => path.extname(file) === ".json")
		.map((file) => {
			const filePath = path.join(directoryPath, file);
			try {
				const content = fs.readFileSync(filePath, "utf8");
				const parsed = JSON.parse(content);

				if (!isCtrfReport(parsed)) {
					console.warn(`Skipping invalid CTRF report file: ${file}`);
					return null;
				}

				return normalizeLegacyReport(parsed as LegacyCTRFReport);
			} catch (error) {
				console.warn(`Failed to read or parse file '${file}':`, error);
				return null;
			}
		})
		.filter((report): report is CTRFReport => report !== null);

	if (reports.length === 0) {
		throw new Error(
			`No valid CTRF reports found in the directory '${directoryPath}'.`,
		);
	}

	return reports;
}

/**
 * Reads all CTRF report files matching a glob pattern.
 *
 * @param pattern The glob pattern to match files (e.g., ctrf/*.json).
 * @returns An array of parsed `CtrfReport` objects.
 * @throws If no valid CTRF reports are found.
 */

export function readReportsFromGlobPattern(pattern: string): CTRFReport[] {
	let files = glob.sync(pattern);

	// Preserve escaped glob patterns before trying Windows path separators.
	if (files.length === 0 && process.platform === "win32") {
		files = glob.sync(pattern, { windowsPathsNoEscape: true });
	}

	if (files.length === 0) {
		throw new Error(`No files found matching the pattern '${pattern}'.`);
	}

	const reports: CTRFReport[] = files
		.map((file) => {
			try {
				const content = fs.readFileSync(file, "utf8");
				const parsed = JSON.parse(content);

				if (!isCtrfReport(parsed)) {
					console.warn(`Skipping invalid CTRF report file: ${file}`);
					return null;
				}

				return normalizeLegacyReport(parsed as LegacyCTRFReport);
			} catch (error) {
				console.warn(`Failed to read or parse file '${file}':`, error);
				return null;
			}
		})
		.filter((report): report is CTRFReport => report !== null);

	if (reports.length === 0) {
		throw new Error(
			`No valid CTRF reports found matching the pattern '${pattern}'.`,
		);
	}

	return reports;
}

/**
 * Checks if an object conforms to the `CtrfReport` structure.
 *
 * @param obj The object to validate.
 * @returns `true` if the object matches the `CtrfReport` type; otherwise, `false`.
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function isCtrfReport(obj: any): obj is LegacyCTRFReport {
	return (
		obj &&
		typeof obj === "object" &&
		obj.results &&
		Array.isArray(obj.results.tests) &&
		typeof obj.results.summary === "object" &&
		typeof obj.results.tool === "object"
	);
}
