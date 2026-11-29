import { describe, expect, it, vi } from "vitest";
import type { Application } from "../types/application";
import { detectUpdateByRules, toDetectedUpdate } from "./detect";
import { matchApplications, normalizeCompany } from "./match";
import { localDateTimeToIso, readStatusUpdate } from "./read-update";
import type { MessageSnapshot } from "./message-snapshot";

const REJECTION = `Hi Alex,

Thank you for taking the time to interview with us for the Senior Front-end Engineer role.
Unfortunately, after careful consideration, we have decided to move forward with other candidates whose experience more closely matches our needs.

We wish you the best in your search.
The Storyteq Talent Team`;

const INVITE = `Hi Alex,

Thanks for applying to Northwind Labs! We'd like to invite you to a technical interview next Tuesday at 15:00.
Join here: https://meet.google.com/abc-defg-hij

Best, Jane`;

describe("detectUpdateByRules", () => {
  it("a rejection that mentions the interview is a rejection", () => {
    const update = detectUpdateByRules(REJECTION);
    expect(update.kind).toBe("rejected");
    expect(update.quote).toMatch(/^Unfortunately, after careful consideration/);
  });

  it("an interview invite, with its meeting link", () => {
    expect(detectUpdateByRules(INVITE)).toEqual({
      kind: "interview",
      quote: "We'd like to invite you to a technical interview next Tuesday at 15:00.",
      interview: { link: "https://meet.google.com/abc-defg-hij" },
    });
  });

  it.each([
    ["We are pleased to offer you the position of Product Designer.", "offer"],
    ["Please find your offer letter attached.", "offer"],
    ["We regret to inform you that the position has been filled.", "rejected"],
    ["Unfortunately we are unable to offer you a role at this time.", "rejected"],
    ["Thank you for your application! We have received it and will review it soon.", "received"],
    ["Could you pick a slot here: https://calendly.com/acme/30min", "interview"],
    ["Helaas hebben we besloten om met een andere kandidaat verder te gaan.", "rejected"],
    ["Let's grab lunch on Friday.", "other"],
    // Good news isn't a rejection.
    ["Congratulations, you were selected for the final interview round. Please book a call here.", "interview"],
    ["Your application was successful and we would like to make you an offer.", "offer"],
    ["You were shortlisted! We'd like to invite you to a first interview.", "interview"],
    ["We tried to reach you by phone but were unsuccessful.", "other"],
    // Bad news, phrased with the same words.
    ["We're sorry to say you were not selected for this role.", "rejected"],
    ["Your application was unsuccessful on this occasion.", "rejected"],
  ])("%s -> %s", (text, kind) => {
    expect(detectUpdateByRules(text).kind).toBe(kind);
  });
});

describe("toDetectedUpdate", () => {
  it("keeps valid fields and drops bad ones", () => {
    expect(
      toDetectedUpdate({
        kind: "interview",
        company: " Picnic ",
        position: "",
        interview: { date: "2026-12-01", time: "25:00", name: "Screening", link: "javascript:alert(1)" },
        quote: "We'd like to invite you",
      }),
    ).toEqual({
      kind: "interview",
      company: "Picnic",
      quote: "We'd like to invite you",
      interview: { date: "2026-12-01", name: "Screening" },
    });
  });

  it("rejects unknown kinds", () => {
    expect(toDetectedUpdate({ kind: "hired" })).toBeNull();
    expect(toDetectedUpdate(null)).toBeNull();
  });
});

const app = (over: Partial<Application> & Pick<Application, "id" | "name">): Application => ({
  url: "",
  status: "PENDING",
  archived: false,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  ...over,
});

const APPS = [
  app({ id: "storyteq", name: "Storyteq", position: "Senior Full Stack Engineer", url: "https://storyteq.teamtailor.com/jobs/1" }),
  app({ id: "northwind-fe", name: "Northwind Labs", position: "Front-end Engineer", url: "https://boards.greenhouse.io/northwind/jobs/2" }),
  app({ id: "northwind-be", name: "Northwind Labs", position: "Backend Engineer", url: "https://northwind.com/careers/3" }),
  app({ id: "acme", name: "Acme B.V.", position: "Designer", url: "https://acme.nl/jobs" }),
  app({ id: "lemonade", name: "Lemonade", position: "Engineer", url: "https://jobs.lever.co/lemonade/4" }),
];

describe("normalizeCompany", () => {
  it.each([
    ["Acme B.V.", "acme"],
    ["Globex Inc.", "globex"],
    ["Café & Co", "cafe"],
    ["Northwind Labs", "northwind labs"],
  ])("%s -> %s", (name, key) => expect(normalizeCompany(name)).toBe(key));
});

describe("matchApplications", () => {
  const ids = (matches: ReturnType<typeof matchApplications>) => matches.map((m) => m.application.id);

  it("finds the company in the signature", () => {
    expect(ids(matchApplications(APPS, { text: REJECTION }))[0]).toBe("storyteq");
  });

  it("uses the AI's company, and the position to pick between roles", () => {
    const matches = matchApplications(APPS, { company: "Northwind Labs Inc", position: "Backend Engineer" });
    expect(ids(matches)).toEqual(["northwind-be", "northwind-fe"]);
  });

  it("matches the sender's domain (ignoring legal forms)", () => {
    expect(ids(matchApplications(APPS, { sender: { name: "Jane", email: "jane@acme.nl" } }))).toEqual(["acme"]);
  });

  it("matches the company part of an ATS job link", () => {
    expect(ids(matchApplications(APPS, { sender: { email: "no-reply@lemonade.com" } }))).toEqual(["lemonade"]);
  });

  it("ignores ATS and mail-provider senders", () => {
    expect(matchApplications(APPS, { sender: { name: "Greenhouse", email: "no-reply@greenhouse.io" } })).toEqual([]);
    expect(matchApplications(APPS, { sender: { name: "Someone", email: "someone@gmail.com" } })).toEqual([]);
  });

  it("uses the sender name without the ATS part", () => {
    const matches = matchApplications(APPS, { sender: { name: "Storyteq via Teamtailor", email: "x@teamtailor-mail.com" } });
    expect(ids(matches)).toEqual(["storyteq"]);
  });

  it("nothing for an unrelated message", () => {
    expect(matchApplications(APPS, { text: "Your parcel is on its way." })).toEqual([]);
  });
});

const snapshot = (text: string, extra: Partial<MessageSnapshot> = {}): MessageSnapshot => ({
  url: "https://mail.google.com/mail/u/0/#inbox/1",
  title: "Your application - Gmail",
  text,
  fromSelection: false,
  ...extra,
});

describe("readStatusUpdate", () => {
  it("without AI: rules + matching", async () => {
    const result = await readStatusUpdate(snapshot(REJECTION), APPS);
    expect(result.source).toBe("rules");
    expect(result.update.kind).toBe("rejected");
    expect(result.matches[0]?.application.id).toBe("storyteq");
    expect(result.notice).toMatch(/no AI/);
  });

  it("with AI: sends the sender, time and zone, and uses the AI's company", async () => {
    const detect = vi.fn().mockResolvedValue({
      kind: "interview",
      company: "Northwind Labs",
      position: "Front-end Engineer",
      interview: { date: "2026-12-01", time: "15:00" },
    });
    const now = new Date("2026-11-29T10:00:00.000Z");
    const result = await readStatusUpdate(
      snapshot(INVITE, { sender: { name: "Jane Doe", email: "jane@northwind.com" }, subject: "Next steps" }),
      APPS,
      detect,
      now,
    );
    expect(detect).toHaveBeenCalledWith(
      expect.objectContaining({ sender: "Jane Doe <jane@northwind.com>", subject: "Next steps", now: now.toISOString(), timeZone: expect.any(String) }),
    );
    expect(result.source).toBe("ai");
    expect(result.matches.map((m) => m.application.id)).toEqual(["northwind-fe", "northwind-be"]);
  });

  it.each([
    [{ status: 503 }, /AI isn't set up/],
    [{ status: 502 }, /AI couldn't read this/],
  ])("AI error %o falls back to the rules", async (error, notice) => {
    const result = await readStatusUpdate(snapshot(REJECTION), APPS, vi.fn().mockRejectedValue(error));
    expect(result.update.kind).toBe("rejected");
    expect(result.notice).toMatch(notice);
  });
});

describe("localDateTimeToIso", () => {
  it("reads local date and time", () => {
    expect(localDateTimeToIso("2026-12-01", "15:00")).toBe(new Date(2026, 11, 1, 15, 0).toISOString());
    expect(localDateTimeToIso("2026-12-01")).toBeUndefined();
  });
});
