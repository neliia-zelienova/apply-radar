import { describe, expect, it, vi } from "vitest";
import { createApiClient } from "./client";
import { shareIntentUrl } from "../types/share";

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

const link = {
  code: "AbCdEfGhIjKlMnOpQrStUv",
  url: "https://blipfer.test/r/AbCdEfGhIjKlMnOpQrStUv",
  imageUrl: "https://blipfer.test/r/AbCdEfGhIjKlMnOpQrStUv/image.png",
  createdAt: "2026-12-28T12:00:00.000Z",
  text: "9 weeks into my job search: 3 applications · 1 interview. Tracked with Blipfer.",
  theme: "dark",
  displayName: "Ann",
  offerCompany: null,
  reused: false,
  upToDate: true,
};

describe("api.shares", () => {
  it("creates a link, trimming the name and leaving out empty options", async () => {
    const { api, fetchMock } = setup(() => json(link, 201));
    await expect(
      api.shares.create("s1", { theme: "dark", displayName: "  ", showOfferCompany: false }),
    ).resolves.toEqual(link);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://api.example/api/job-search/s1/share");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ theme: "dark", showOfferCompany: false });
  });

  it("reads the current link or null", async () => {
    const { api } = setup((url) =>
      url.includes("s1") ? json({ share: link }) : json({ share: null }),
    );
    await expect(api.shares.current("s1")).resolves.toMatchObject({ code: link.code });
    await expect(api.shares.current("s2")).resolves.toBeNull();
  });

  it("fetches the picture as a blob with the options in the query", async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const { api, fetchMock } = setup(
      () => new Response(png, { status: 200, headers: { "Content-Type": "image/png" } }),
    );
    const blob = await api.shares.image("s1", {
      format: "portrait",
      theme: "light",
      displayName: " Ann ",
      showOfferCompany: true,
    });
    expect(blob.size).toBe(4);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "https://api.example/api/job-search/s1/share/image?format=portrait&theme=light&displayName=Ann&showOfferCompany=true",
    );
  });

  it("throws ApiError for a failed picture", async () => {
    const { api } = setup(() => json({ message: "Job search with ID s1 not found" }, 404));
    await expect(api.shares.image("s1", { format: "square", theme: "light" })).rejects.toMatchObject({
      status: 404,
      message: "Job search with ID s1 not found",
    });
  });

  it("stops sharing", async () => {
    const { api, fetchMock } = setup(() => new Response(null, { status: 204 }));
    await api.shares.stop("s1");
    expect(fetchMock.mock.calls[0][1]?.method).toBe("DELETE");
  });
});

describe("shareIntentUrl", () => {
  const url = "https://blipfer.test/r/abc";
  const text = "9 weeks & 3 applications · tracked";
  it("builds each network's link", () => {
    expect(shareIntentUrl("linkedin", url, text)).toBe(
      "https://www.linkedin.com/sharing/share-offsite/?url=https%3A%2F%2Fblipfer.test%2Fr%2Fabc",
    );
    expect(shareIntentUrl("x", url, text)).toBe(
      `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
    );
    expect(shareIntentUrl("threads", url, text)).toBe(
      `https://www.threads.com/intent/post?text=${encodeURIComponent(text)}&url=${encodeURIComponent(url)}`,
    );
  });
});
