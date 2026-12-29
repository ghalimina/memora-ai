# Connect Claude to MEMORA AI

Claude can then search your conversations and tasks. It can only read, and only in the workspaces you pick.

## Connect

1. In the MEMORA AI app, open **Settings**, then **AI access**, and copy the connection address. It looks like `https://<project>.supabase.co/functions/v1/mcp`.
2. In Claude, open **Settings**, then **Connectors**, and add a custom connector. Paste the address.
3. Claude opens the MEMORA AI page. Sign in with your MEMORA AI account.
4. Pick the workspaces Claude may read, then approve.

A free Claude plan has room for one custom connector, so remove another one first if needed.

## Try it

- "Search MEMORA for what we decided about the launch."
- "Which of my open tasks are due this week?"
- "Summarize my last three business conversations."
- "Read the full session about the budget."

## The tools

| Tool | What it does | Filters |
| --- | --- | --- |
| `search` | Finds passages in transcripts, by meaning and by words | workspace, dates, limit |
| `summary_search` | Finds summaries, key points, decisions and follow-ups. An empty search gives the latest sessions | workspace, dates, limit |
| `todo_search` | Finds tasks, with owner, due date and the sentence behind each one | status, person, due date, workspace, limit |
| `fetch` | Reads one full session. Long transcripts come in pages | page |

## Change or stop access

Open **Settings**, then **AI access** in the app. You can switch each workspace on or off, stop an assistant completely, and see what was read and when. A change applies to the assistant's next request.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| "The user has not shared any workspace" | Open AI access in the app and switch on a workspace |
| "No shared workspace matches" | Claude asked for a workspace you did not share. The message lists the shared ones |
| The sign-in page does not open | The website address in Supabase must match the published site, without a slash at the end |
| Claude cannot connect | Copy the address again from the app. It must match exactly |

## For reviewers

- Sign-in is OAuth 2.1 with PKCE, and assistants can register themselves. A request without sign-in gets `401` and the address of the sign-in details.
- All four tools are marked read-only. The database also refuses writes from any assistant token.
- To check separation, connect with only the business workspace shared, then ask for something that exists only in the personal one. Nothing should be found.
- The automated checks are in [functions.test.ts](../supabase/tests/functions.test.ts) and [access.test.ts](../supabase/tests/access.test.ts).
