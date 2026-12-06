import { describe, expect, it } from "vitest";
import type { JobSearch } from "../types/job-search";
import { searchPeriod, searchTitle } from "./job-search";

const search = (overrides: Partial<JobSearch> = {}): JobSearch => ({
  id: "s1",
  name: "",
  startedAt: "2026-09-15T10:00:00.000Z",
  endedAt: null,
  outcome: null,
  applicationCount: 0,
  ...overrides,
});

const day = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

describe("searchPeriod", () => {
  it("says since when for the current search", () => {
    expect(searchPeriod(search())).toBe(`since ${day("2026-09-15T10:00:00.000Z")}`);
  });

  it("gives both dates for a past search", () => {
    const past = search({ endedAt: "2026-12-04T10:00:00.000Z" });
    expect(searchPeriod(past)).toBe(
      `${day("2026-09-15T10:00:00.000Z")} – ${day("2026-12-04T10:00:00.000Z")}`,
    );
  });
});

describe("searchTitle", () => {
  it("prefers the name", () => {
    expect(searchTitle(search({ name: "Winter 2026" }))).toBe("Winter 2026");
  });

  it("falls back to the period", () => {
    expect(searchTitle(search())).toBe(`Job search ${searchPeriod(search())}`);
    const past = search({ endedAt: "2026-12-04T10:00:00.000Z" });
    expect(searchTitle(past)).toBe(searchPeriod(past));
  });
});
