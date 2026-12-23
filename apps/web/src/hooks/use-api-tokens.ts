import { useCallback, useEffect, useState } from "react";
import type {
  ApiToken,
  ApiTokenLifetimeDays,
  ApiTokenScope,
  CreatedApiToken,
} from "@apply-radar/shared";
import { api } from "../api";
import { config } from "../config";

/** Where AI agents connect: the API's MCP endpoint, as a full URL. */
export const mcpUrl = () => new URL(`${config.apiUrl}/mcp`, window.location.origin).href;

/** The Claude Code command that connects Blipfer, with the token filled in. */
export const claudeCodeCommand = (token: string) =>
  `claude mcp add --transport http --scope user blipfer ${mcpUrl()} --header "Authorization: Bearer ${token}"`;

/**
 * The signed-in user's AI agent tokens. `tokens` is null until the first load,
 * so "no tokens yet" (show "Connect AI agent") isn't confused with "loading".
 */
export const useApiTokens = () => {
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      setTokens(await api.apiTokens.list());
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't load your tokens.");
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const create = useCallback(
    async (input: {
      name: string;
      scope: ApiTokenScope;
      expiresInDays: ApiTokenLifetimeDays | null;
    }): Promise<CreatedApiToken> => {
      const created = await api.apiTokens.create(input);
      // The list never keeps the token itself.
      const listed: ApiToken = {
        id: created.id,
        name: created.name,
        scope: created.scope,
        prefix: created.prefix,
        createdAt: created.createdAt,
        lastUsedAt: created.lastUsedAt,
        expiresAt: created.expiresAt,
      };
      setTokens((current) => [listed, ...(current ?? [])]);
      return created;
    },
    [],
  );

  const revoke = useCallback(async (id: string) => {
    await api.apiTokens.revoke(id);
    setTokens((current) => (current ?? []).filter((t) => t.id !== id));
  }, []);

  return { tokens, error, reload, create, revoke };
};
