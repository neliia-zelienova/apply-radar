import { describe, expect, it } from "vitest";
import { ApplicationStatus, type Application } from "../types/application";
import { parseCsv } from "../utils/csv";
import { fromDateInputValue } from "../utils/date";
import {
  applicationsToCsv,
  CSV_MAX_ROWS,
  CsvImportError,
  draftProblems,
  draftToInput,
  findDuplicates,
  looksLikeLink,
  parseApplicationsCsv,
} from "./csv";

const TODAY = "2026-12-28";

const app = (overrides: Partial<Application> = {}): Application => ({
  id: "a1",
  name: "Northwind Labs",
  url: "https://careers.northwind.example/jobs/42",
  status: ApplicationStatus.INTERVIEW,
  archived: false,
  createdAt: fromDateInputValue("2026-11-03"),
  updatedAt: "2026-11-10T09:00:00.000Z",
  position: "Senior Front-end Engineer",
  description: "React, TypeScript, design systems.",
  notes: "- referral from Anna\n- salary 90k",
  favorite: true,
  ...overrides,
});

const parse = (csv: string) => parseApplicationsCsv(csv, TODAY);

describe("applicationsToCsv", () => {
  it("writes the columns, oldest first, with labels and local dates", () => {
    const csv = applicationsToCsv([
      app({ id: "b", name: "Copperleaf", createdAt: fromDateInputValue("2026-12-01"), status: ApplicationStatus.OFFERED }),
      app(),
    ]);
    const [header, first, second] = parseCsv(csv);
    expect(header).toEqual([
      "Company", "Position", "Status", "Applied", "Link", "Summary", "Notes", "Favorite", "Archived", "Interviews",
    ]);
    expect(first.slice(0, 4)).toEqual(["Northwind Labs", "Senior Front-end Engineer", "Interview", "2026-11-03"]);
    expect(first[6]).toBe("- referral from Anna\n- salary 90k");
    expect(first.slice(7, 9)).toEqual(["yes", "no"]);
    expect(second.slice(0, 3)).toEqual(["Copperleaf", "Senior Front-end Engineer", "Offer"]);
  });

  it("lists interviews in time order, one per line", () => {
    const csv = applicationsToCsv([
      app({
        interviews: [
          { id: "i2", scheduledAt: new Date(2026, 11, 3, 14, 0).toISOString(), name: "Technical", locationLink: "https://meet.example/x" },
          { id: "i1", scheduledAt: new Date(2026, 10, 20, 9, 30).toISOString(), name: "Screening", notes: "with\nAnna" },
        ],
      }),
    ]);
    expect(parseCsv(csv)[1][9]).toBe(
      "2026-11-20 09:30 · Screening · with Anna\n2026-12-03 14:00 · Technical · https://meet.example/x",
    );
  });

  it("adds the job search column when asked", () => {
    const rows = parseCsv(applicationsToCsv([app()], () => "Spring 2026"));
    expect(rows[0].at(-1)).toBe("Job search");
    expect(rows[1].at(-1)).toBe("Spring 2026");
  });

  it("comes back the same when imported", () => {
    const original = [app(), app({ id: "b", name: "Copperleaf", url: "", position: "", favorite: false, archived: true, status: ApplicationStatus.REJECTED })];
    const { drafts, ignored } = parse(applicationsToCsv(original));
    expect(ignored).toEqual(["Interviews"]);
    expect(drafts.map((d) => d.guessed)).toEqual([{}, {}]);
    expect(drafts.map(draftToInput)).toEqual(
      original.map((a) => ({
        name: a.name,
        position: a.position,
        status: a.status,
        createdAt: a.createdAt,
        url: a.url,
        description: a.description,
        notes: a.notes,
        favorite: a.favorite,
        archived: a.archived,
      })),
    );
  });
});

describe("parseApplicationsCsv", () => {
  it("matches other trackers' column names", () => {
    const { columns, ignored, drafts } = parse(
      "Employer,Job Title,Stage,Date Applied,Job URL,Comments,Salary\nAcme,Engineer,Interviewing,2026-10-01,acme.example/jobs/1,call back,90k",
    );
    expect(columns).toEqual({
      name: "Employer",
      position: "Job Title",
      status: "Stage",
      appliedDate: "Date Applied",
      url: "Job URL",
      notes: "Comments",
    });
    expect(ignored).toEqual(["Salary"]);
    expect(drafts[0]).toMatchObject({
      line: 2,
      name: "Acme",
      position: "Engineer",
      status: ApplicationStatus.INTERVIEW,
      appliedDate: "2026-10-01",
      url: "acme.example/jobs/1",
      notes: "call back",
      guessed: {},
    });
  });

  it("refuses files it can't use", () => {
    expect(() => parse("")).toThrow(CsvImportError);
    expect(() => parse("Company,Status\n")).toThrow(/no rows/);
    expect(() => parse("Position,Status\nEngineer,Applied")).toThrow(/No company column/);
    const many = ["Company", ...Array.from({ length: CSV_MAX_ROWS + 1 }, (_, i) => `C${i}`)].join("\n");
    expect(() => parse(many)).toThrow(/up to 1000/);
  });

  it("reads statuses by label, synonym or API name; others become Applied, marked", () => {
    const { drafts } = parse("Company,Status\nA,offer\nB,REJECTED\nC,Phone screen\nD,ghosted\nE,");
    expect(drafts.map((d) => d.status)).toEqual([
      ApplicationStatus.OFFERED,
      ApplicationStatus.REJECTED,
      ApplicationStatus.INTERVIEW,
      ApplicationStatus.PENDING,
      ApplicationStatus.PENDING,
    ]);
    expect(drafts[3].guessed.status).toMatch(/“ghosted” isn't a Blipfer status/);
    expect(drafts[4].guessed.status).toMatch(/No status/);
    expect(drafts[0].guessed.status).toBeUndefined();
  });

  it("without a status or date column, uses the defaults without marking every row", () => {
    const { drafts } = parse("Company\nAcme");
    expect(drafts[0]).toMatchObject({ status: ApplicationStatus.PENDING, appliedDate: TODAY, guessed: {} });
  });

  it("reads the usual date formats", () => {
    const { drafts } = parse(
      [
        "Company,Applied",
        "A,2026-03-04",
        "B,2026/03/04",
        "C,04.03.2026",
        "D,4 Mar 2026",
        "E,March 4, 2026",
        "F,2026-03-04T10:00:00",
      ].join("\n").replace("March 4, 2026", '"March 4, 2026"'),
    );
    expect(drafts.map((d) => d.appliedDate)).toEqual(Array(6).fill("2026-03-04"));
    expect(drafts.every((d) => !d.guessed.appliedDate)).toBe(true);
  });

  it("works out day/month order from the file, and marks it when it can't", () => {
    expect(parse("Company,Applied\nA,25/03/2026\nB,04/03/2026").drafts.map((d) => d.appliedDate)).toEqual([
      "2026-03-25",
      "2026-03-04",
    ]);
    expect(parse("Company,Applied\nA,03/25/2026\nB,04/03/2026").drafts.map((d) => d.appliedDate)).toEqual([
      "2026-03-25",
      "2026-04-03",
    ]);
    const unclear = parse("Company,Applied\nA,04/03/2026\nB,05/05/2026").drafts;
    expect(unclear[0]).toMatchObject({ appliedDate: "2026-03-04" });
    expect(unclear[0].guessed.appliedDate).toMatch(/day\/month/);
    expect(unclear[1].guessed.appliedDate).toBeUndefined();
  });

  it("uses today for dates it can't read, marked", () => {
    const { drafts } = parse("Company,Applied\nA,last week\nB,2026-02-30\nC,");
    expect(drafts.map((d) => d.appliedDate)).toEqual([TODAY, TODAY, TODAY]);
    expect(drafts[0].guessed.appliedDate).toMatch(/Couldn't read “last week”/);
    expect(drafts[1].guessed.appliedDate).toMatch(/Couldn't read/);
    expect(drafts[2].guessed.appliedDate).toMatch(/No date/);
  });

  it("cleans names the API would refuse, marked", () => {
    const { drafts } = parse('Company,Position\n"Acme | EU","Engineer [Remote]"');
    expect(drafts[0]).toMatchObject({ name: "Acme – EU", position: "Engineer (Remote)" });
    expect(drafts[0].guessed.name).toMatch(/Changed from “Acme \| EU”/);
    expect(drafts[0].guessed.position).toBeDefined();
  });

  it("leaves out text that isn't a link, and shortens long notes, marked", () => {
    const longNotes = "word ".repeat(150);
    const { drafts } = parse(`Company,Link,Notes\nA,see email,"${longNotes}"\nB,https://ok.example/1,short`);
    expect(drafts[0].url).toBe("");
    expect(drafts[0].guessed.url).toMatch(/isn't a link/);
    expect(drafts[0].notes.length).toBeLessThanOrEqual(500);
    expect(drafts[0].notes.endsWith("…")).toBe(true);
    expect(drafts[0].guessed.notes).toMatch(/Shortened to 500/);
    expect(drafts[1].guessed).toEqual({});
  });

  it("reads yes/no columns", () => {
    const { drafts } = parse("Company,Favorite,Archived\nA,yes,0\nB,x,TRUE\nC,maybe,");
    expect(drafts.map((d) => [d.favorite, d.archived])).toEqual([[true, false], [true, true], [false, false]]);
    expect(drafts[2].guessed.favorite).toMatch(/“maybe” isn't yes or no/);
  });
});

describe("draftProblems", () => {
  const draft = () => parse("Company,Link\nAcme,https://acme.example/1").drafts[0];

  it("is empty for a good draft", () => {
    expect(draftProblems(draft())).toEqual({});
  });

  it("needs a company, a date and a real link", () => {
    expect(draftProblems({ ...draft(), name: " ", appliedDate: "", url: "not a link" })).toEqual({
      name: "Enter the company.",
      appliedDate: "Enter a date.",
      url: "Enter a link, like https://jobs.example.com/123.",
    });
  });

  it("refuses a Summary or link longer than the API takes", () => {
    expect(
      draftProblems({ ...draft(), description: "x".repeat(1001), url: `https://acme.example/${"a".repeat(2040)}` }),
    ).toEqual({ description: "Up to 1000 characters.", url: "Up to 2048 characters." });
  });

  it("refuses characters the API refuses, also when typed", () => {
    expect(draftProblems({ ...draft(), name: "A|B", position: "<b>" })).toMatchObject({
      name: expect.stringMatching(/Remove/),
      position: expect.stringMatching(/Remove/),
    });
  });
});

describe("findDuplicates", () => {
  const drafts = parse(
    [
      "Company,Position,Link",
      "Northwind Labs,Anything,http://www.careers.northwind.example/jobs/42/?utm_source=x#apply",
      "northwind labs, senior front-end engineer ,",
      "Copperleaf,Dev,https://copperleaf.example/1",
      "Copperleaf,Dev,https://copperleaf.example/1",
      "Bluefin,Designer,",
    ].join("\n"),
  ).drafts;

  it("finds rows already in Blipfer by link, or by company and position without a link", () => {
    const found = findDuplicates(drafts, [app()]);
    expect(found.get(2)).toEqual({ company: "Northwind Labs" });
    expect(found.get(3)).toEqual({ company: "Northwind Labs" });
  });

  it("finds rows repeated in the file, keeping the first", () => {
    const found = findDuplicates(drafts, []);
    expect(found.has(4)).toBe(false);
    expect(found.get(5)).toEqual({ company: "Copperleaf", line: 4 });
    expect(found.has(6)).toBe(false);
  });

  it("a row without a company isn't what a later row repeats", () => {
    const blank = parse("Company,Position\n,Dev\n,Dev\nAcme,Dev").drafts;
    expect(findDuplicates(blank, []).size).toBe(0);
  });

  it("with a link, a different link is a different job", () => {
    const [d] = parse("Company,Position,Link\nNorthwind Labs,Senior Front-end Engineer,https://northwind.example/other").drafts;
    expect(findDuplicates([d], [app()]).size).toBe(0);
  });
});

describe("looksLikeLink", () => {
  it("accepts what the API's IsUrl accepts", () => {
    for (const link of [
      "jobs.example.com/1",
      "https://boards.greenhouse.io/acme/jobs/1?gh_jid=1",
      "http://192.168.1.10:8080/x",
      "https://xn--80ak6aa92e.com/",
      "https://société.example.fr/emploi",
      "www.acme.co.uk/careers#apply",
      "jobs@example.com",
      "http://1.2.3.4",
      "https://user:pw@example.com/x",
      "example.com:8080/jobs",
    ]) {
      expect(looksLikeLink(link), link).toBe(true);
    }
  });

  // ftp:// is refused here though the API takes it: not a job link.
  it("refuses what the API refuses", () => {
    for (const value of [
      "my_company.com/jobs/1",
      "1.5",
      "localhost:3000/jobs",
      "https://example.c/1",
      "https://-bad.example/1",
      "ftp://files.example.com/x",
      "mailto:jobs@example.com",
      "acme example.com",
      "https://",
      "//example.com/x",
      "example.com:99999/x",
      "https://example.com./x",
      "example.123",
    ]) {
      expect(looksLikeLink(value), value).toBe(false);
    }
  });
});
