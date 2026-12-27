Connect an AI agent, such as Claude Code, to Blipfer and work with your job search in plain words. The agent uses Blipfer's MCP server (Model Context Protocol), with a token you create.

## What you can ask

- "Add this job to Blipfer: https://…"
- "What's waiting for a reply for more than a week? Draft follow-up emails."
- "I have a technical interview with Northwind on Thursday at 14:00. Add it."
- "Move Orbit Analytics to Offer and note the salary they mentioned."
- "Give me a summary of my job search this week."

## Connect Claude Code

1. Sign in to the [dashboard](/dashboard) and open **AI agents** in the account menu. On a computer, before your first token, there's also a robot button after **Add application**.
2. Create a token. Choose **Read and write** to let the agent add and change applications, or **Read only**, and how long it works (90 days unless you pick another time).
3. Copy the command shown with your token and run it in a terminal:

   `claude mcp add --transport http --scope user blipfer https://blipfer.web.app/api/mcp --header "Authorization: Bearer <your token>"`

4. Start Claude Code and ask about your applications.

The token is shown only once. If you lose it, or it expires, create a new one. Remove the old connection first, because Claude Code won't add a second server with the same name, then run the new command:

`claude mcp remove --scope user blipfer`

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
- The Claude Code command contains the token, so your terminal saves it in its history (for example `~/.zsh_history`). If others can read that file, delete the line.
- What the agent reads goes to the AI service you use with it, under that service's terms. See the [Privacy Policy](/privacy).
