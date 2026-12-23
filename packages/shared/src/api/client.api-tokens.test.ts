import { describe, expect, it, vi } from "vitest";
import { isApiTokenExpired } from "../types/api-token";
import { createApiClient } from "./client";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

const setup = (respond: (url: string, init?: RequestInit) => Response) => {
  const fetchMock = vi.fn((url: string, init?: RequestInit) =>
    Promise.resolve(respond(url, init)),
  );
  const api = createApiClient({
    baseUrl: "https://api.example/api",
    tokens: { get: async () => "token", set: async () => {} },
    fetch: fetchMock as unknown as typeof fetch,
  });
  return { api, fetchMock };
};

const row = {
  id: "t1",
  name: "Claude Code",
  scope: "WRITE",
  prefix: "blp_3fK9",
  createdAt: "2026-12-22T10:00:00.000Z",
  lastUsedAt: null,
  expiresAt: null,
};

describe("api.apiTokens", () => {
  it("lists tokens", async () => {
    const { api, fetchMock } = setup(() => json([row, { ...row, id: "t2", scope: "READ", lastUsedAt: "2026-12-22T11:00:00.000Z" }]));
    const tokens = await api.apiTokens.list();
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example/api/users/me/tokens");
    expect(tokens).toEqual([row, { ...row, id: "t2", scope: "READ", lastUsedAt: "2026-12-22T11:00:00.000Z" }]);
  });

  it("creates a token and returns it once", async () => {
    const { api, fetchMock } = setup(() => json({ ...row, token: "blp_secret" }, 201));
    const created = await api.apiTokens.create({ name: "Claude Code", scope: "WRITE" });
    expect(created.token).toBe("blp_secret");
    const [, init] = fetchMock.mock.calls[0];
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({
      name: "Claude Code",
      scope: "WRITE",
      expiresInDays: null,
    });
  });

  it("sends the expiry and reads it back", async () => {
    const expiresAt = "2027-03-22T12:00:00.000Z";
    const { api, fetchMock } = setup(() => json({ ...row, expiresAt, token: "blp_secret" }, 201));
    const created = await api.apiTokens.create({ name: "x", scope: "READ", expiresInDays: 90 });
    expect(created.expiresAt).toBe(expiresAt);
    expect(JSON.parse(String(fetchMock.mock.calls[0][1]?.body))).toMatchObject({ expiresInDays: 90 });
  });

  it("tells when a token has expired", () => {
    const now = Date.parse("2026-12-23T12:00:00.000Z");
    expect(isApiTokenExpired({ expiresAt: null }, now)).toBe(false);
    expect(isApiTokenExpired({ expiresAt: "2026-12-23T11:59:59.000Z" }, now)).toBe(true);
    expect(isApiTokenExpired({ expiresAt: "2026-12-24T12:00:00.000Z" }, now)).toBe(false);
  });

  it("fails clearly when the server doesn't return the token", async () => {
    const { api } = setup(() => json(row, 201));
    await expect(api.apiTokens.create({ name: "x", scope: "READ" })).rejects.toThrow(/new token/);
  });

  it("revokes a token", async () => {
    const { api, fetchMock } = setup(() => json({ id: "t1" }));
    await api.apiTokens.revoke("t1");
    expect(fetchMock.mock.calls[0][0]).toBe("https://api.example/api/users/me/tokens/t1");
    expect(fetchMock.mock.calls[0][1]?.method).toBe("DELETE");
  });
});
