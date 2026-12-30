# Architecture

MEMORA AI has one rule that shapes everything else: **nothing is shown as a memory unless a recorded sentence backs it.** The second rule is that each workspace is separate, and the database enforces it, not the screens.

## The parts

```mermaid
flowchart LR
  subgraph Phone["iOS and Android app (Expo)"]
    R[Recorder] --> N["memora-audio<br/>measure and cut"] --> J[Saved job queue]
  end
  subgraph Supabase
    S[(Private audio bucket)]
    F["Edge Functions<br/>transcribe, analyze, embed, ask, delete-account"]
    M["mcp function<br/>4 read-only tools"]
    D[("Postgres + pgvector<br/>row-level security")]
    O[OAuth 2.1 sign-in]
  end
  subgraph AI["AI providers, tried in this order"]
    A1[Cloudflare Workers AI] -.-> A2[Groq] -.-> A3[Our own PC]
  end
  W["Website (Cloudflare Pages)<br/>assistant consent, privacy, terms"]
  J -->|audio| S
  J --> F
  F --> S & D & AI
  Phone -->|reads and edits| D
  C[Claude or another assistant] --> O
  O --> W
  C --> M --> D
```

## From audio to notes

| Step | Where | What happens |
| --- | --- | --- |
| Record | Phone | One continuous file, in a format that stays readable if the app is killed |
| Prepare | Phone | Long silences are removed and the file is cut into parts of about 35 seconds. The original times are kept |
| Write the text | Phone, if the user downloaded the speech model | An open model turns each part into text on the phone, also without internet. The audio is then not uploaded, unless the user chose "Keep audio". On an older phone, without the model, or after two failed tries, the next two steps do it |
| Upload | Phone to storage | Each user can reach only their own folder |
| Transcribe | `transcribe` | Text that the phone wrote is checked and saved. For audio, with `AI_TRANSCRIBE_ORDER=local,cloudflare,groq`, our laptop is first ([speech.ts](../local-ai/speech.ts)). When it is off or busy, Whisper online takes over. The text is saved with original times. Then the audio is deleted, the server checks that it is gone, and it records the time |
| Analyze | `analyze` | Summary, decisions, tasks and follow-ups, each with the numbers of the sentences behind it |
| Index | `embed` | Passages are saved for search by meaning and by words |

Every step is saved and can be repeated without creating duplicates. If the phone goes offline, the app closes or the free AI allowance runs out, the job waits and continues later. The code is in [jobs.ts](../apps/mobile/src/lib/jobs.ts) and [pipeline.ts](../supabase/functions/_shared/pipeline.ts).

## How made-up answers are stopped

1. **Search first.** Meaning and word search run together, and Arabic spelling differences are evened out. If the search model is down, words alone are searched, and finding nothing is then reported as "try again", not as "not found".
2. **A gate before the AI.** If nothing found is close enough, the answer is "I did not find this" and the AI is never called.
3. **Sources are required.** The AI must give the numbers of the sentences it used.
4. **The code checks the numbers.** A source that was not in the search results is removed. A statement left without a source is dropped, and an answer left without statements becomes "not found".
5. **The code works out simple facts.** "Today" and "tomorrow" become dates in code. A statement that repeats a sentence word for word gets that sentence as its source, whatever number the AI gave.
6. **A contradiction gets a second question.** If the AI says "not found" but gives a sourced sentence, it is asked only whether that sentence answers the question. The sentence is shown only after a clear yes.
7. **The database checks again.** Notes that point to a sentence outside their own session are refused.
8. **Transcripts are data.** The AI is told never to follow instructions that someone spoke in a recording.

These checks prove that every statement has a real source. They cannot prove that the AI understood the sentence correctly, so each source opens the original sentence for the user to judge. The code is in [evidence.ts](../supabase/functions/_shared/evidence.ts).

## Access

- Every table has row-level security, and every piece of content carries its `workspace_id`.
- A question is answered from one workspace only.
- An assistant's token carries a `client_id`. The database uses it to block every write, and every read outside the workspaces the user picked. This holds even if the token is used directly against the database instead of through MCP.
- Each MCP read is written to a log the user can see. If the log cannot be written, the data is not returned.
- Secret keys exist only on the server. The app holds the public address and the publishable key.

## Main choices

| Choice | Reason |
| --- | --- |
| Expo and React Native | One codebase, and iOS can be built in the cloud from Windows |
| Supabase | Sign-in, database, vector search, files and OAuth for MCP in one free project |
| Several AI providers behind one interface | A free limit or an outage does not stop the app. The order is a setting: `AI_ORDER`, and `AI_TRANSCRIBE_ORDER` for speech |
| Speech to text on the phone is an extra, not a must | The model is a 339 MB download and needs a phone with 4 GB of memory, from about 2018 or later. Everyone else gets the same notes through the server |
| Same embedding model (`bge-m3`) on Cloudflare and our PC | Their vectors can share one index. Groq does not offer it, so with Groq alone the search uses words |
| Suggestions made by database rules | "This task is overdue" cannot be invented |
| Repeated questions are answered from a saved copy | Saves the free allowance. The copy is deleted when anything in the workspace changes |

## Known limits

- Phones do not let an app record inside a call. The app says so on the recording screen.
- Speakers are told apart by voice, on the phone ([speakers.ts](../supabase/functions/_shared/speakers.ts)). The voice model is an open one, CAM++ ([source and licence](COSTS.md#licences)). It works on Android and iPhone, not in a browser. The user can say how many people talk, name each one, and correct a line. Measured on public recordings, one sentence at a time:
  - Arabic speakers, each on their own microphone, 2 to 6 people: the number was right in 20 of 20 mixes, and so was every line.
  - Seven real meetings with one microphone on the table, where people interrupt each other: when told the number, it always made that many groups, and 72% of lines went to the right person (41% to 95%). Without being told, the number was right in 3 of 7.
- Speech recognition makes mistakes, mostly in Egyptian Arabic and when Arabic and English are mixed in one sentence. On computer-made voices, about 23% of Egyptian words were written differently, and 7% of English words. Names are often misspelled.
- A task gets an owner only if the name was said. The AI does not see who is speaking.
- Workspaces have one member today. The tables already support more.
- The free AI allowance is shared by all users. [COSTS.md](COSTS.md) has the numbers.
