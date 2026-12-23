/**
 * Personal access token for AI agents (API `ApiTokens`): lets an MCP client
 * such as Claude Code read and update the user's applications.
 */

/** What a token may do. Same values as the Prisma `ApiTokenScope` enum. */
export const ApiTokenScope = {
  /** Read applications, interviews and job searches. */
  READ: "READ",
  /** Read, plus add and change (never delete). */
  WRITE: "WRITE",
} as const;

export type ApiTokenScope = (typeof ApiTokenScope)[keyof typeof ApiTokenScope];

export interface ApiToken {
  id: string;
  name: string;
  scope: ApiTokenScope;
  /** First characters of the token (e.g. "blp_3fK9"), to tell tokens apart. */
  prefix: string;
  /** ISO date-time. */
  createdAt: string;
  /** ISO date-time, to within a few minutes; null when never used. */
  lastUsedAt: string | null;
  /** ISO date-time when it stops working; null when it never expires. */
  expiresAt: string | null;
}

/** How long a new token can last, in days (or null: no expiry). */
export const API_TOKEN_LIFETIMES_DAYS = [7, 30, 90, 365] as const;
export type ApiTokenLifetimeDays = (typeof API_TOKEN_LIFETIMES_DAYS)[number];

/** True once the token's expiry has passed. */
export const isApiTokenExpired = (token: Pick<ApiToken, "expiresAt">, now = Date.now()) =>
  token.expiresAt !== null && new Date(token.expiresAt).getTime() <= now;

/** Returned once, on create: the only time the token itself is available. */
export interface CreatedApiToken extends ApiToken {
  token: string;
}
