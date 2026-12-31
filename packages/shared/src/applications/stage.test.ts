import { describe, expect, it } from "vitest";
import { ApplicationStatus as S, type Application } from "../types/application";
import { furthestStage, keepFurthestStage, radarRing } from "./stage";

const app = (over: Partial<Application>): Application => ({
  id: "a",
  name: "IKEA",
  url: "",
  status: S.PENDING,
  archived: false,
  createdAt: "2026-12-01T10:00:00.000Z",
  updatedAt: "2026-12-01T10:00:00.000Z",
  ...over,
});

describe("radar ring", () => {
  it("is the status's own ring when not rejected", () => {
    for (const status of [S.PENDING, S.INTERVIEW, S.OFFERED]) {
      expect(radarRing(app({ status, reachedStatus: S.OFFERED }))).toBe(status);
    }
  });

  it("keeps a rejection on the stage it got to", () => {
    expect(
      radarRing(app({ status: S.REJECTED, reachedStatus: S.INTERVIEW })),
    ).toBe(S.INTERVIEW);
    expect(
      radarRing(app({ status: S.REJECTED, reachedStatus: S.OFFERED })),
    ).toBe(S.OFFERED);
    // Interviews saved, nothing from the API (device-only data).
    expect(radarRing(app({ status: S.REJECTED, interviewCount: 1 }))).toBe(
      S.INTERVIEW,
    );
    expect(
      radarRing(
        app({
          status: S.REJECTED,
          interviews: [{ id: "i", scheduledAt: "2026-12-02T10:00:00Z" }],
        }),
      ),
    ).toBe(S.INTERVIEW);
  });

  it("keeps the outer ring for a rejection straight after applying", () => {
    expect(radarRing(app({ status: S.REJECTED }))).toBe(S.REJECTED);
    expect(
      radarRing(app({ status: S.REJECTED, reachedStatus: S.PENDING })),
    ).toBe(S.REJECTED);
  });
});

describe("furthest stage", () => {
  it("counts interviews saved on the device before the API's count catches up", () => {
    expect(
      furthestStage(
        app({
          status: S.REJECTED,
          interviewCount: 0,
          interviews: [{ id: "i", scheduledAt: "2026-12-02T10:00:00Z" }],
        }),
      ),
    ).toBe(S.INTERVIEW);
  });

  it("is the highest of the API's, the status and the interviews", () => {
    expect(furthestStage(app({ status: S.PENDING }))).toBe(S.PENDING);
    expect(furthestStage(app({ status: S.PENDING, interviewCount: 2 }))).toBe(
      S.INTERVIEW,
    );
    expect(
      furthestStage(app({ status: S.INTERVIEW, reachedStatus: S.OFFERED })),
    ).toBe(S.OFFERED);
  });

  it("survives moving to Rejected on the device", () => {
    const before = app({ status: S.INTERVIEW });
    const after = keepFurthestStage(before, { ...before, status: S.REJECTED });
    expect(after.reachedStatus).toBe(S.INTERVIEW);
    expect(radarRing(after)).toBe(S.INTERVIEW);
    // Moved back on the device: counts at its status now, like the API.
    const offered = app({ status: S.OFFERED, reachedStatus: S.OFFERED });
    const back = keepFurthestStage(offered, { ...offered, status: S.PENDING });
    expect(back.reachedStatus).toBe(S.PENDING);
    const rejected = keepFurthestStage(back, { ...back, status: S.REJECTED });
    expect(radarRing(rejected)).toBe(S.REJECTED);
    // Edited while rejected: keeps its stage.
    const kept = keepFurthestStage(after, { ...after, notes: "x" });
    expect(radarRing(kept)).toBe(S.INTERVIEW);
    // Nothing to keep: left as it was.
    const plain = app({ status: S.PENDING });
    expect(keepFurthestStage(plain, { ...plain, notes: "x" })).toEqual({
      ...plain,
      notes: "x",
    });
  });
});
