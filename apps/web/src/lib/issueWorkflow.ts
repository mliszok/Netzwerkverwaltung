export const issueKey = (issue: { type: string; objectType: string; objectId: number }) => `${issue.type}:${issue.objectType}:${issue.objectId}`;
