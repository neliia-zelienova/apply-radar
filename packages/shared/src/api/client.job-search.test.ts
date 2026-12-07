import { describe, expect, it, vi } from "vitest";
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

describe("api.jobSearches", () => {
  it("lists searches and normalizes them", async () => {
    const { api } = setup(() =>
      json([
        {
          id: "s2",
          name: "",
          startedAt: "2026-12-04T10:00:00.000Z",
          endedAt: null,
          outcome: null,
          applicationCount: 1,
        },
        {
          id: "s1",
          name: "Autumn",
          startedAt: "2026-09-01T10:00:00.000Z",
          endedAt: "2026-12-04T10:00:00.000Z",
          outcome: "PAUSED",
          applicationCount: 12,
        },
      ]),
    );

    await expect(api.jobSearches.list()).resolves.toEqual([
      expect.objectContaining({ id: "s2", endedAt: null, outcome: null }),
      expect.objectContaining({ id: "s1", outcome: "PAUSED", applicationCount: 12 }),
    ]);
  });

  it("starts a new search with only the fields given", async () => {
    const { api, fetchMock } = setup(() =>
      json({ id: "s3", name: "", startedAt: "2026-12-04T10:00:00.000Z", endedAt: null, outcome: null, applicationCount: 0 }, 201),
    );

    await api.jobSearches.start({ outcome: "OFFER" });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example/api/job-search");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ outcome: "OFFER" });
  });
});

describe("api.applications.list", () => {
  const emptyPage = { data: [], meta: { hasNext: false } };

  it("asks for the current search by default", async () => {
    const { api, fetchMock } = setup(() => json(emptyPage));
    await api.applications.list();
    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls).toHaveLength(2); // active + archived
    expect(urls.every((u) => u.includes("jobSearch=current"))).toBe(true);
  });

  it("passes another scope through", async () => {
    const { api, fetchMock } = setup(() => json(emptyPage));
    await api.applications.list("all");
    expect(fetchMock.mock.calls.every(([url]) => url.includes("jobSearch=all"))).toBe(true);
  });

  it("keeps the job search id of each application", async () => {
    const { api } = setup((url) =>
      url.includes("archived=false")
        ? json({
            data: [
              {
                application: {
                  id: "a1",
                  name: "IKEA",
                  url: "",
                  status: "PENDING",
                  archived: false,
                  createdAt: "2026-12-01T00:00:00.000Z",
                  updatedAt: "2026-12-01T00:00:00.000Z",
                  jobSearchId: "s2",
                },
              },
            ],
            meta: { hasNext: false },
          })
        : json(emptyPage),
    );
    const [app] = await api.applications.list();
    expect(app.jobSearchId).toBe("s2");
  });
});
