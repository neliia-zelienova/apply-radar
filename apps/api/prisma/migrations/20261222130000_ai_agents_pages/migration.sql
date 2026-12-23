-- AI agents (MCP): a help page at /ai-agents, and a privacy policy section.
-- Pages are edited in the DB, so nothing is overwritten: the page is only
-- added if missing, and the policy section only goes in once, before
-- "## Cookies and browser storage" (a policy without that heading is left
-- alone: add the section by hand).

INSERT INTO "pages" ("slug", "title", "body") VALUES
('ai-agents', 'Use Blipfer with AI agents', $md$
Connect an AI agent, such as Claude Code, to Blipfer and work with your job search in plain words. The agent uses Blipfer's MCP server (Model Context Protocol), with a token you create.

## What you can ask

- "Add this job to Blipfer: https://…"
- "What's waiting for a reply for more than a week? Draft follow-up emails."
- "I have a technical interview with Northwind on Thursday at 14:00. Add it."
- "Move Orbit Analytics to Offer and note the salary they mentioned."
- "Give me a summary of my job search this week."

## Connect Claude Code

1. Sign in to the [dashboard](/dashboard) and open **AI agents** in the account menu (or press **Connect AI agent** in the header).
2. Create a token. Choose **Read and write** to let the agent add and change applications, or **Read only**, and how long it works (90 days unless you pick another time).
3. Copy the command shown with your token and run it in a terminal:

   `claude mcp add --transport http --scope user blipfer https://blipfer.web.app/api/mcp --header "Authorization: Bearer <your token>"`

4. Start Claude Code and ask about your applications.

The token is shown only once. If you lose it, or it expires, create a new one and run the command again.

## Other MCP clients

Any MCP client that supports HTTP servers with a custom header works:

- **URL:** `https://blipfer.web.app/api/mcp`
- **Header:** `Authorization: Bearer <your token>`

## What the agent can do

- **Read:** list and search applications, open one with its notes and interviews, get a summary of your search (what's waiting for a reply, upcoming interviews), and list your job searches.
- **Add and change** (with a Read and write token): add an application, add one from a link (Blipfer reads the page with AI), update status, details and notes, archive, and add interviews.
- **Never delete:** there are no delete tools. To hide an application, the agent archives it.

## Safety

- Each token sees only your own data. Revoke a token any time under **AI agents**: agents using it stop working immediately. A token with an expiry stops working on its own then.
- Treat a token like a password. Don't paste it into shared files or chats.
- What the agent reads goes to the AI service you use with it, under that service's terms. See the [Privacy Policy](/privacy).
$md$)
ON CONFLICT ("slug") DO NOTHING;

UPDATE "pages"
SET "body" = replace(
      "body",
      '## Cookies and browser storage',
      $md$## AI agents (MCP)

- **Your choice:** you can connect your own AI agent (for example Claude Code) to Blipfer under **AI agents** in the web app's account menu. Nothing is shared with an agent unless you create a token.
- **What it can do:** with your token, the agent can read your applications, interviews and job searches and, if you allow it, add and change them. It can't delete anything, and it can't see other people's data.
- **Tokens:** Blipfer stores only a fingerprint (hash) of each token, with its name, access level, expiry date and roughly when it was last used. Revoke a token any time; agents using it stop working immediately.
- **Your agent's AI service:** what the agent reads is sent to the AI service you use it with (for example Anthropic, for Claude Code), under that service's terms. Blipfer doesn't control what the agent does with it.
- **Adding from a link:** when an agent adds a job from a link, the page is read the same way as **Add by link** above.

## Cookies and browser storage$md$
    ),
    "updated_at" = CURRENT_TIMESTAMP
WHERE "slug" = 'privacy'
  AND "body" LIKE '%## Cookies and browser storage%'
  AND "body" NOT LIKE '%## AI agents (MCP)%';

-- A changed policy gets a new date (only if the section went in above).
UPDATE "pages"
SET "body" = regexp_replace("body", '_Last updated: [^_\n]*_', '_Last updated: 23 December 2026_')
WHERE "slug" = 'privacy' AND "body" LIKE '%## AI agents (MCP)%'
  AND "body" NOT LIKE '%_Last updated: 23 December 2026_%';
