import { createGitHubClient } from "./client.js";

/** Reusing a name replaces this caller's report and retains its version history. */
export async function publishPRArtifact(
	owner: string,
	repo: string,
	pullNumber: number,
	name: string,
	body: string,
	commitOid: string,
	type: "generic" | "embedded_html" = "generic",
): Promise<void> {
	const octokit = await createGitHubClient();
	await octokit.request(
		"PUT /repos/{owner}/{repo}/pulls/{pull_number}/artifacts/{identifier}",
		{
			owner,
			repo,
			pull_number: pullNumber,
			identifier: name,
			type,
			body,
			commit_oid: commitOid,
			headers: {
				accept: "application/vnd.github+json",
				"X-GitHub-Api-Version": "2026-03-10",
			},
		},
	);
}
