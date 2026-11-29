/**
 * End-to-end check of "Update application status" (context menu) with the
 * built extension loaded in Chromium and a mocked API.
 *
 *   pnpm --filter apply-radar-extension build
 *   node e2e/status-update.e2e.cjs
 *
 * The native right-click menu can't be clicked by Playwright, and the capture
 * function lives inside the bundled worker. So the test runs the same capture
 * function (compiled from packages/shared) in the fixture page and writes the
 * context menu hand-off itself, like page-import.e2e.cjs does.
 */
const { chromium } = require("playwright");
const fs = require("fs");
const http = require("http");
const path = require("path");

const EXT = path.resolve(__dirname, "../dist");
const FIXTURES = path.join(__dirname, "fixtures");
const OUT = path.join(__dirname, "output");
const CAPTURE_SRC = path.resolve(__dirname, "../../../packages/shared/src/status-update/message-snapshot.ts");
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64({ alg: "none" })}.${b64({ sub: "u1", name: "Alex Tester", email: "alex@example.com", exp: Math.floor(Date.now() / 1000) + 3600 })}.x`;
const results = [];
const check = (name, ok, extra = "") => results.push(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  — " + extra : ""}`);

// esbuild comes with Vite.
const esbuild = require(require.resolve("esbuild", { paths: [path.dirname(require.resolve("vite/package.json"))] }));
const captureScript = esbuild.transformSync(fs.readFileSync(CAPTURE_SRC, "utf8"), {
  loader: "ts",
  format: "iife",
  globalName: "ApplyRadarCapture",
}).code;

const day = 86400000;
const ago = (d) => new Date(Date.now() - d * day).toISOString();
const APPS = [
  { id: "storyteq", name: "Storyteq", position: "Senior Full Stack Engineer", url: "https://storyteq.teamtailor.com/jobs/1", status: "PENDING", createdAt: ago(7) },
  { id: "northwind-fe", name: "Northwind Labs", position: "Front-end Engineer", url: "https://boards.greenhouse.io/northwind/jobs/2", status: "PENDING", createdAt: ago(5) },
  { id: "northwind-be", name: "Northwind Labs", position: "Backend Engineer", url: "https://northwind.com/careers/3", status: "PENDING", createdAt: ago(4) },
  { id: "acme", name: "Acme", position: "Product Designer", url: "https://acme.example/jobs/4", status: "INTERVIEW", createdAt: ago(20) },
].map((a) => ({ archived: false, updatedAt: a.createdAt, interviews: [], ...a }));

const serveFixtures = () =>
  new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const file = path.join(FIXTURES, path.basename(new URL(req.url, "http://x").pathname));
      if (!fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      fs.createReadStream(file).pipe(res);
    });
    server.listen(0, "127.0.0.1", () => resolve(server));
  });

(async () => {
  if (!fs.existsSync(path.join(EXT, "manifest.json"))) {
    throw new Error("Build the extension first: pnpm --filter apply-radar-extension build");
  }
  fs.mkdirSync(OUT, { recursive: true });
  const server = await serveFixtures();
  const SITE = `http://127.0.0.1:${server.address().port}`;
  const context = await chromium.launchPersistentContext("", {
    channel: "chromium",
    headless: true,
    viewport: { width: 600, height: 860 },
    deviceScaleFactor: 2,
    args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  });
  const sw = context.serviceWorkers()[0] || (await context.waitForEvent("serviceworker"));
  const extId = new URL(sw.url()).host;

  // Mocked API.
  const api = { detect: { status: 503, body: { message: "AI parsing is not configured" } }, detectCalls: [], patches: [], posts: [] };
  await context.route((url) => !url.href.startsWith(SITE) && !url.protocol.startsWith("chrome"), async (route) => {
    const req = route.request();
    const p = new URL(req.url()).pathname;
    const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204 });
    if (p === "/auth/refresh") return json({ access_token: jwt });
    if (p === "/users/me") return json({ avatar: null });
    if (p === "/application/detect-status") { api.detectCalls.push(req.postDataJSON()); return json(api.detect.body, api.detect.status); }
    if (p === "/application" && req.method() === "GET") {
      if (api.listDelay) await new Promise((resolve) => setTimeout(resolve, api.listDelay));
      const archived = new URL(req.url()).searchParams.get("archived") === "true";
      return json({ data: APPS.filter((a) => a.archived === archived).map((application) => ({ application })), meta: { hasNext: false } });
    }
    if (p.startsWith("/application/") && req.method() === "PATCH") {
      const body = req.postDataJSON();
      api.patches.push({ id: p.split("/").pop(), body });
      const app = APPS.find((a) => `/application/${a.id}` === p);
      return json({ ...app, ...body, interviews: (body.interviews ?? app.interviews).map((iv, i) => ({ id: `iv${i}`, ...iv })) });
    }
    if (p === "/application" && req.method() === "POST") {
      const b = req.postDataJSON();
      api.posts.push(b);
      return json({ id: "new-1", ...b, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), interviews: [] });
    }
    return route.continue();
  });

  await sw.evaluate((token) => chrome.storage.local.set({ loginType: "google", jwt: token }), jwt);
  const mail = await context.newPage();
  const panel = await context.newPage();
  await panel.goto(`chrome-extension://${extId}/index.html`);
  await panel.getByText("Storyteq").first().waitFor({ timeout: 10000 });

  /** Runs the capture in the mail page (optionally after selecting `select`), then hands it to the panel. */
  const handOff = async (file, { select } = {}) => {
    await mail.goto(`${SITE}/${file}`);
    await mail.addScriptTag({ content: captureScript });
    if (select) {
      await mail.evaluate((text) => {
        const p = [...document.querySelectorAll("p")].find((el) => el.textContent.includes(text));
        const range = document.createRange();
        range.selectNodeContents(p);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
      }, select);
    }
    const snapshot = await mail.evaluate(() => window.ApplyRadarCapture.captureMessageSnapshot());
    await sw.evaluate((s) => chrome.storage.session.set({ pendingStatusUpdate: { id: crypto.randomUUID(), snapshot: s } }), snapshot);
    return snapshot;
  };
  const combo = (name) => panel.getByRole("combobox", { name });
  const comboText = async (name) => (await combo(name).textContent())?.trim();
  const dialog = panel.getByRole("dialog");

  // 1. Gmail rejection, AI not set up: rules + matching by sender name/text.
  const s1 = await handOff("mail-rejection.html");
  check("Capture: Gmail subject, sender and message body", s1.subject === "Your application at Storyteq" && s1.sender?.email === "no-reply@teamtailor-mail.com" && s1.text.startsWith("Hi Alex") && !s1.text.includes("Inbox"), JSON.stringify({ subject: s1.subject, sender: s1.sender }));
  check("Capture: the user's email is removed from the title", s1.title === "Your application at Storyteq - Gmail", s1.title);
  await panel.getByText("Looks like a rejection").waitFor({ timeout: 8000 });
  check("Rejection card opens from the hand-off", true);
  check("…matched to Storyteq", (await comboText("Application")) === "Storyteq · Senior Full Stack Engineer", await comboText("Application"));
  check("…new status Rejected", (await comboText("New status")) === "Rejected");
  check("…says AI isn't set up", await dialog.getByText("AI isn't set up").isVisible());
  check("…shows the quote", await dialog.getByText(/decided to move forward with other candidates/).isVisible());
  const call = api.detectCalls[0] ?? {};
  check("AI got sender, subject, time and zone", call.sender === "Storyteq via Teamtailor <no-reply@teamtailor-mail.com>" && call.subject === "Your application at Storyteq" && !!call.now && !!call.timeZone, JSON.stringify({ sender: call.sender, tz: call.timeZone }));
  await panel.screenshot({ path: `${OUT}/status-01-rejection.png` });
  await dialog.getByRole("button", { name: "Update" }).click();
  await dialog.waitFor({ state: "detached" });
  check("Update saves REJECTED on Storyteq", api.patches.at(-1)?.id === "storyteq" && api.patches.at(-1)?.body.status === "REJECTED", JSON.stringify(api.patches.at(-1)));

  // 2. Interview invite read by AI: picks the role, prefills the interview.
  api.detect = {
    status: 200,
    body: { result: { kind: "interview", company: "Northwind Labs", position: "Backend Engineer", interview: { date: "2026-12-01", time: "15:00", name: "Technical interview", link: "https://meet.google.com/abc-defg-hij" }, quote: "We'd like to invite you to a technical interview next Tuesday at 15:00." } },
  };
  const s2 = await handOff("mail-invite.html");
  check("Capture: the open message, not a collapsed one", s2.sender?.email === "jane@northwind.com" && !s2.text.includes("looking forward"), JSON.stringify(s2.sender));
  await panel.getByText("Looks like an interview invite").waitFor({ timeout: 8000 });
  check("Interview card: Northwind Backend role chosen", (await comboText("Application")) === "Northwind Labs · Backend Engineer", await comboText("Application"));
  const box = dialog.getByRole("checkbox", { name: "Add the interview" });
  check("…interview prefilled", (await box.getAttribute("aria-checked")) === "true" && (await dialog.getByLabel("Interview date").inputValue()) === "2026-12-01" && (await dialog.getByLabel("Interview time").inputValue()) === "15:00" && (await dialog.getByLabel("Interview link").inputValue()) === "https://meet.google.com/abc-defg-hij");
  check("…shows Applied → Interview", await dialog.getByLabel("Status change").isVisible());
  await panel.screenshot({ path: `${OUT}/status-02-interview.png` });
  // The other Northwind role is offered too.
  await combo("Application").click();
  check("…other Northwind role listed as likely", await panel.getByRole("option", { name: "Northwind Labs · Front-end Engineer" }).isVisible());
  await panel.screenshot({ path: `${OUT}/status-03-picker.png` });
  await panel.keyboard.press("Escape");
  await dialog.getByRole("button", { name: "Update" }).click();
  await dialog.waitFor({ state: "detached" });
  const p2 = api.patches.at(-1);
  const expectedAt = await panel.evaluate(() => new Date(2026, 11, 1, 15, 0).toISOString());
  check("Update saves INTERVIEW with the interview", p2?.id === "northwind-be" && p2.body.status === "INTERVIEW" && p2.body.interviews?.length === 1 && p2.body.interviews[0].scheduledAt === expectedAt && p2.body.interviews[0].name === "Technical interview", JSON.stringify(p2?.body));

  // 3. Selected text, AI fails: rules read the offer, the text names Acme.
  api.detect = { status: 502, body: { message: "AI service request failed" } };
  const s3 = await handOff("mail-invite.html", { select: "pleased to offer" });
  check("Capture: selected text only, without the open email's sender", s3.fromSelection && s3.text.startsWith("Some text selected") && !s3.sender && !s3.subject, s3.text.slice(0, 40));
  const inMessage = await mail.evaluate(() => {
    const p = [...document.querySelectorAll(".a3s p")].find((el) => el.textContent.includes("invite you"));
    const range = document.createRange();
    range.selectNodeContents(p);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
    return window.ApplyRadarCapture.captureMessageSnapshot();
  });
  check("Capture: text selected in the email keeps its sender", inMessage.fromSelection && inMessage.sender?.email === "jane@northwind.com" && inMessage.subject === "Next steps");
  await panel.getByText("Looks like an offer").waitFor({ timeout: 8000 });
  check("Offer card: Acme matched from the text", (await comboText("Application")) === "Acme · Product Designer" && (await comboText("New status")) === "Offer");
  check("…says AI couldn't read it", await dialog.getByText("AI couldn't read this").isVisible());

  // 3b. While the card is open, a context-menu job page waits.
  await sw.evaluate(() => chrome.storage.session.set({ pendingPageImport: { id: "job-1", snapshot: { url: "https://jobs.initech.example/7", title: "Data Engineer at Initech", meta: {}, jsonLd: [], text: "" } } }));
  await panel.waitForTimeout(800);
  const waiting = await sw.evaluate(() => chrome.storage.session.get("pendingPageImport"));
  check("Open card isn't replaced by a context-menu job page", waiting.pendingPageImport?.id === "job-1" && (await dialog.getByText("Looks like an offer").isVisible()));
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await panel.getByLabel("Company Name").waitFor({ timeout: 5000 });
  check("…the job form opens once the card is closed", (await panel.getByLabel("Company Name").inputValue()) === "Initech");
  await panel.getByRole("button", { name: "Cancel" }).click();
  const discard = panel.getByRole("button", { name: "Discard", exact: true });
  if (await discard.isVisible().catch(() => false)) await discard.click();
  await panel.getByLabel("Company Name").waitFor({ state: "detached" });

  // 4. No matching application: add it as new, with the detected status.
  api.detect = { status: 503, body: {} };
  await mail.goto("about:blank");
  await sw.evaluate(() =>
    chrome.storage.session.set({
      pendingStatusUpdate: {
        id: "nm",
        snapshot: { url: "https://mail.example/1", title: "Re: Data Engineer", text: "Hi Alex, we regret to inform you that the role has been filled. Initech HR", fromSelection: true },
      },
    }),
  );
  await panel.getByText("Looks like a rejection").waitFor({ timeout: 8000 });
  check("No match: asks to pick or add", await dialog.getByText("Couldn't tell which application").isVisible() && (await comboText("Application")) === "Choose an application");
  check("…Update disabled until one is picked", await dialog.getByRole("button", { name: "Update" }).isDisabled());
  await panel.screenshot({ path: `${OUT}/status-04-no-match.png` });
  await dialog.getByRole("button", { name: "Add as new" }).click();
  await panel.getByLabel("Company Name").fill("Initech");
  await panel.getByLabel("Position").fill("Data Engineer");
  await panel.getByRole("button", { name: "Save" }).click();
  await panel.getByLabel("Company Name").waitFor({ state: "detached" });
  check("Add as new saves with status Rejected", api.posts.at(-1)?.name === "Initech" && api.posts.at(-1)?.status === "REJECTED", JSON.stringify(api.posts.at(-1)));

  // 5. Menu items are registered (onInstalled ran in the module worker).
  const menus = await sw.evaluate(async () => {
    const ok = async (id) => chrome.contextMenus.update(id, {}).then(() => true, (e) => String(e));
    return [await ok("apply-radar-status-from-selection"), await ok("apply-radar-status-from-page")];
  });
  check("Context menu items registered", menus.every((m) => m === true), JSON.stringify(menus));

  // 6. Dark theme screenshot of the interview card.
  await panel.evaluate(() => document.documentElement.classList.add("dark"));
  api.detect = { status: 200, body: { result: { kind: "interview", company: "Northwind Labs", position: null, interview: { date: null, time: null, name: null, link: "https://calendly.com/northwind/30min" }, quote: "Please pick a time that works for you." } } };
  await handOff("mail-invite.html");
  await panel.getByText("Looks like an interview invite").waitFor({ timeout: 8000 });
  check("No fixed time: interview not added by default", (await dialog.getByRole("checkbox", { name: "Add the interview" }).getAttribute("aria-checked")) === "false");
  await panel.screenshot({ path: `${OUT}/status-05-dark.png` });
  await dialog.getByRole("button", { name: "Cancel" }).click();

  // 7. Cold open, as from a real menu click: the hand-off is written before the
  // panel opens, and the applications arrive late.
  api.detect = { status: 503, body: {} };
  api.listDelay = 1500;
  await panel.close();
  await sw.evaluate((s) => chrome.storage.session.set({ pendingStatusUpdate: { id: "cold", snapshot: s } }), s1);
  const cold = await context.newPage();
  await cold.goto(`chrome-extension://${extId}/index.html`);
  await cold.getByText("Looks like a rejection").waitFor({ timeout: 10000 });
  const matched = await cold
    .waitForFunction(() => document.querySelector('[role="combobox"][aria-label="Application"]')?.textContent?.includes("Storyteq"), null, { timeout: 6000 })
    .then(() => true, () => false);
  check("Cold open: matched once the applications load", matched, (await cold.getByRole("combobox", { name: "Application" }).textContent())?.trim());
  api.listDelay = 0;

  console.log(results.join("\n"));
  await context.close();
  server.close();
  if (results.some((line) => line.startsWith("FAIL"))) process.exit(1);
})().catch((e) => {
  console.log(results.join("\n"));
  console.error(e);
  process.exit(1);
});
