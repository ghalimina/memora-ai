# MEMORA AI: Team 4 Analysis and Plan

Team: Alaa Waleed (lead), Ahmed Masri, Mina Ghaly
Last updated: Tuesday 29 December 2026, 1:50 PM (Cairo time)
Deadline: Thursday 31 December, 12:00 PM. **Our internal target for sending: 10:30 AM.**

**The product in one sentence:** an app that records your meetings and important conversations with your consent, extracts the summary, decisions and tasks, and answers your questions using the exact words that were said.

---

## 1. Summary

1. **This contest can be lost before it is won.** There are 10 mandatory conditions. Failing any one of them rules out a win, whatever the score. They come first, then the 100 points.
2. **The four hardest parts** are building iOS without a Mac, background recording, Egyptian Arabic transcription accuracy, and an MCP server with real sign-in. We test all four today before 6 PM, before building the remaining screens.
3. **Free tiers were cut in December 2026.** Any plan based on older Groq or Gemini limits will stall while the judges are testing.
4. **Free Gemini is ruled out.** Its terms let Google use the content to develop its models and let human reviewers read it. That conflicts with "privacy by design".
5. **What sets us apart:** every statement the app makes opens its source in one tap, and users choose which workspaces Claude can see.

### What each person does now

| Person | First step |
|---|---|
| **Alaa** | Send the message in section 2 to Moody and Andrew, confirm Expo and the roles, and record two minutes of English |
| **Ahmed** | Get an Android phone ready for testing, and record two minutes of Egyptian Arabic |
| **Mina** | Open Supabase, Cloudflare, Groq and Expo accounts with no payment card, and record two minutes of mixed Arabic and English |
| **Everyone** | Who has an iPhone? Never send account keys in any chat |

---

## 2. Questions to send Moody and Andrew now

The answers to the first two can change the plan. The message is ready to copy:

> Hi Moody, Andrew. Team 4 has six quick questions so we stay inside the zero-cost rule:
>
> 1. Does the company have a paid Apple Developer account we can use for iOS signing and TestFlight? If not, will you accept a simulator build plus a reproducible unsigned release build?
> 2. Does the company have a Google Play Console account? If not, is a signed AAB plus an installable APK enough?
> 3. Are these free tiers approved: Supabase, Cloudflare (Workers AI and Pages), Groq, Expo EAS, GitHub Actions? No payment card will be attached to any of them.
> 4. Can we use an existing company mailbox or SMTP for sign-up and password-reset emails?
> 5. How will judges install the iOS app, and roughly how many will test at the same time?
> 6. How long is each team's pitch?

Until they reply, we work on the worst case: no Apple account.

---

## 3. How the points are won

| Category | Points | What earns them |
|---|---|---|
| AI intelligence and memory accuracy | 25 | Answers with sources, a clear refusal when the information is missing, and a measured test result we can show |
| Product completeness | 20 | All nine TwinMind items working on a real phone |
| UX/UI | 15 | Arabic and English, correct RTL, and designed empty, loading and error states |
| Technical execution and architecture | 15 | Permissions enforced in the database, tests, and a build that can be repeated from source |
| Business value | 10 | A clear use: company meetings, and commitments that don't get lost |
| Innovation | 10 | A source behind every statement, and user control over AI access |
| Pitch and demo | 5 | A rehearsed demo and a backup video |

AI and completeness together are 45 points, so most of our time goes there.

### The 10 mandatory conditions

| Condition | How we prove it |
|---|---|
| Zero cost | A `COSTS.md` table listing every service and its plan, with no payment card on any account |
| Security and privacy | RLS on every table, and no secret keys inside the app |
| User consent | Two separate screens: consent to processing, and a confirmation before every recording |
| Workspace access controls | An automated test: user B tries to reach user A's data and fails |
| TwinMind parity | The table in section 4 |
| Working MCP server | Tested from Claude with a brand-new account |
| No blocking defect | A full run on a real device before submission |
| Reproducible build | A team member makes a clean clone and builds from the README |
| Privacy policy and terms | In the app and at a public link |
| No fabricated answers | The code rejects any answer without a real source (section 7) |

---

## 4. TwinMind: where we match and where we win

What their website and App Store page show: all-day recording, transcription in 140+ languages, summaries, a daily digest, chat with your memories, calendar and email connections, an offline mode, and MCP on paid plans (Pro from $11.99 a month according to their website).

**Gaps we found:**
- No advertised separation between personal and work. Their "Projects" group memories but do not isolate them.
- The App Store lists the app's own language as English only.
- Visible reviews complain about slow search and unclear privacy. That is only three reviews, so we should not lean on it in the pitch.

| Requirement | Our implementation | Priority |
|---|---|---|
| Background recording with no bot | The microphone, with a visible notification throughout | P0 |
| Transcription and upload of existing recordings | One pipeline for both | P0 |
| Summary, decisions and follow-ups | Structured output, with a source for every item | P0 |
| Ask anything | Hybrid search, then an answer with sources | P0 |
| Tasks and commitments | Who, what, when, and the original sentence | P0 |
| Search across everything | By text and by meaning, tuned for Arabic | P0 |
| Proactive suggestions | SQL rules first, AI for wording only | P0 |
| Personal and business separation | RLS, and a clear switcher at the top of the screen | P0 |
| Audio deleted by default | Deleted after successful transcription, with the deletion time recorded | P0 |

**A limit we must state openly:** iOS does not let an app record a phone call from inside the call. The workaround is to put the call on speaker or take it on another device. We say this during onboarding.

---

## 5. The numbers behind the architecture

| Service | Free allowance | What it means for us |
|---|---|---|
| Cloudflare Workers AI | 10,000 neurons a day, resets at 2 AM Cairo time | Main engine |
| Groq Whisper | 10 requests/minute, 100 requests/day, 2 hours of audio/day, 30 minutes of audio/hour | Transcription backup |
| Groq chat (gpt-oss-120b) | 100 requests/day, 8K tokens/minute | Backup for chat only. A long meeting transcript will not fit |
| Supabase | 500 MB database, 1 GB files, 50 MB per file | Enough. A project pauses after a week without use |
| Supabase Edge Functions | 2 seconds CPU, 150 seconds total, 256 MB | Work is split into small steps |
| Supabase emails | 2 an hour, to project team members only | We need the company's SMTP |
| Expo EAS | 15 iOS and 15 Android builds. The queue can exceed 90 minutes | Build early, and never leave a build to the last minute |
| GitHub Actions (private repo) | $12 monthly credit, about 193 macOS minutes | iOS backup |

The Groq numbers come from their official page, but the page does not make clear whether the table is for the free plan. They match December reports, and we will confirm them in the account dashboard after signing up.

### Daily budget on Cloudflare

Assuming an hour of speech is about 20,000 tokens:

| Operation | Neurons |
|---|---|
| Transcribe one hour of audio | ~2,800 |
| Analyze that hour (gemma-4-26b) | ~240 |
| Index that hour (bge-m3) | ~20 |
| One chat question | ~50 |

So one day covers roughly **two and a half hours of audio plus 50 questions**. Groq adds up to two hours of audio and 100 questions on top.

**In practice:**
- Each user has a daily limit and sees a clear message on reaching it. The session stays saved and is processed later, so nothing is lost.
- During development we use saved transcripts and do not transcribe again for every test.
- The demo account holds 8 to 10 ready sessions, so judges do not start from nothing.
- We do not open multiple accounts to multiply the quota. That puts the zero-cost condition and the services' terms at risk.

---

## 6. Architecture

### Decisions

| Layer | Choice | Reason |
|---|---|---|
| Mobile | Expo / React Native + TypeScript | Builds iOS in the cloud from Windows, and background recording is officially supported |
| Backend | Supabase | Sign-in, database, RLS, pgvector and OAuth for MCP in one place |
| Transcription | Cloudflare whisper-large-v3-turbo, then Groq | Both say they do not retain content by default, and Cloudflare states it does not train on it |
| Analysis and chat | gemma-4-26b, with gpt-oss-120b as backup | Low cost. Final choice after an Arabic test |
| Embeddings | bge-m3 | Multilingual and almost free |
| Web pages | Cloudflare Pages | The OAuth consent screen and policies. Supabase does not serve HTML on its free domain |

We turn on **Zero Data Retention** in Groq's settings, because they may otherwise keep logs for up to 30 days for troubleshooting and abuse investigation.

**Flutter or Expo?** The recommendation is Expo. We change it in one case only: if the team is much stronger in Flutter. We decide before 3 PM and do not revisit it.

### Session flow

```
Record / Upload
  -> consent check -> local file (never lost if offline)
  -> split into ~5 min chunks (on device)
  -> private Storage bucket
  -> transcribe  (Cloudflare -> Groq)  -> transcript segments + timestamps
  -> delete audio, write audio_deleted_at
  -> analyze     -> title, summary, decisions, tasks, follow-ups (each with segment ids)
  -> validate    -> drop any item whose evidence does not exist
  -> embed       -> pgvector + full-text index
  -> suggestions -> in-app + local notifications
```

Every step has a saved status and can be retried alone without duplicating data.

**A sensitive technical point:** we record one continuous file and split it after recording ends. Stopping and restarting the recorder every five minutes can fail on Android with the screen locked, because the system restricts starting the microphone from the background. Splitting needs a small native module on each platform, and the same module handles large uploads. We must also test that the file survives if the app closes suddenly.

### Tables

`profiles`, `workspaces` (personal or business), `workspace_members`, `sessions`, `segments`, `chunks` (embedding + search text), `summaries`, `decisions`, `tasks`, `suggestions`, `consents`, `chat_messages`, `mcp_grants`, `usage_daily`, `audit_log`

Every table that holds content must have a `workspace_id` and RLS.

`sessions.status` moves through: `recorded` → `uploading` → `transcribing` → `analyzing` → `indexing` → `ready`, plus `failed_step` and `quota_waiting`. The mobile app shows this status as it is.

### API contract

This is what lets mobile and backend work in parallel without waiting. We fix it before 3 PM.

| Function | Receives | Returns | Note |
|---|---|---|---|
| `transcribe` | `session_id`, `chunk_index` | Segment count and status | Deletes the chunk's audio once its text is saved |
| `analyze` | `session_id` | Summary, decisions and tasks | Any item without evidence is dropped |
| `embed` | `session_id` | Status | Runs the suggestion rules at the end |
| `ask` | `workspace_id`, `question` | `answer`, `grounded`, `citations[]`, `ai_suggestion` | One workspace per question |
| `mcp` | Streamable HTTP | The four tools | Verifies the token itself |
| `delete-account` | Explicit confirmation | Status | Deletes all data, files and grants |

All of them use the user's JWT. Ordinary reads (sessions, tasks, search) go straight to Supabase under RLS.

### Repo structure

```
apps/mobile/          Expo app (iOS + Android)
apps/web/             OAuth consent, privacy, terms, support
supabase/migrations/  schema + RLS
supabase/functions/   transcribe, analyze, embed, ask, mcp, delete-account
content/              privacy policy and terms (app + site)
evals/                questions, expected answers, runner
docs/                 ARCHITECTURE, MCP_SETUP, INSTALL, COSTS, PRIVACY
store/                icon, screenshots, listing (AR + EN)
```

---

## 7. AI quality and preventing fabrication (25 points and a mandatory condition)

1. **Hybrid search:** meaning and text together, ranked with Reciprocal Rank Fusion, after normalizing Arabic letter variants and removing diacritics.
2. **A gate before the model:** if no result is strong enough, the reply is "I can't find this in your memories" and the AI is never called.
3. **Mandatory sources:** the model returns the ids of the segments it used.
4. **Checked in code:** any segment id that was not in the search results is removed. If no source remains, the answer is rejected.
5. **In the interface:** every source opens the original sentence in the transcript, with the session name and time.
6. **AI never edits the original transcript.** Only the user can.
7. **The transcript is data, not instructions.** If someone in a meeting says "ignore the instructions", the model must not be affected. This case goes in our tests.
8. **A memory is not a suggestion:** any AI opinion appears in a separate card labeled "AI suggestion, not a recorded memory".

### Arabic is the biggest accuracy risk

The research we reviewed puts Whisper's error rate, without extra training, at about 58% on Arabic dialects against 16% on Modern Standard Arabic. It also struggles when Arabic and English are mixed. These are averages across dialects, not Egyptian specifically, so we must measure it ourselves.

**Today's test:** three team recordings of two minutes each (Egyptian, English, and mixed) on Cloudflare and Groq, with and without `initial_prompt`. If Egyptian is weak, the main demo uses English or clearer speech, and we present Arabic as it really performs.

### The accuracy test we will present

30 questions on the demo data: 15 with an answer, 6 without one, 5 that try to cross between workspaces, and 4 that combine several sessions.
**Target:** zero fabrication, zero leaks between workspaces, and at least 85% correct answers. We present the real result, whatever it is.

---

## 8. The MCP server

- **Tools:** `search`, `summary_search`, `todo_search`, `fetch`. All are read-only and marked as read-only.
- **Sign-in:** OAuth 2.1 from Supabase with PKCE and dynamic client registration, so the user only pastes the link and signs in.
- **Consent screen:** the user chooses which workspaces the assistant can see, and can revoke access from the app at any time. This is a competitive advantage, so the design deserves real attention.

**A gap that is easy to miss:** the token Claude receives is a normal Supabase token, so in theory it can talk to the database directly and write to it. Read-only tools are not enough. The block has to be in RLS itself:

```sql
-- OAuth (AI assistant) tokens carry a client_id claim; app tokens should not. Verify in tests.
create policy no_ai_writes on tasks as restrictive for all
  using (true)
  with check ((auth.jwt() ->> 'client_id') is null);

create policy no_ai_deletes on tasks as restrictive for delete
  using ((auth.jwt() ->> 'client_id') is null);

create policy ai_reads_granted_only on tasks as restrictive for select
  using (
    (auth.jwt() ->> 'client_id') is null
    or exists (
      select 1 from mcp_grants g
      where g.user_id = auth.uid()
        and g.client_id = auth.jwt() ->> 'client_id'
        and g.workspace_id = tasks.workspace_id
        and g.revoked_at is null
    )
  );
```

The same pattern applies to every table, to Storage and to RPCs. These restrict access on top of the basic membership policy and do not replace it.

**Technical requirements to check:** the 401 response carries `WWW-Authenticate` with the metadata link, `resource` matches the MCP URL exactly, JWT keys are ES256 or RS256, and the function has `verify_jwt = false` because it verifies tokens itself.

**Small mistakes that cost hours:**
- The Supabase Site URL has no trailing `/`, so the consent page path does not break.
- Signing out on mobile uses `signOut({ scope: 'local' })`, so it does not disconnect Claude by accident.
- `audit_log` is not written with Claude's token, because the no-write policy would reject it. The function writes it with server permissions after verifying the token.
- `mcp_grants` itself must be closed to Claude's token. Otherwise it could grant itself access.

**Acceptance test:** a new Claude account, two users, all four tools, a write attempt that fails, an attempt to reach a workspace that was not granted that fails, and working revocation. Claude's free plan allows only one custom connector, so judges need a free slot.

---

## 9. Innovation: two core ideas, and one if time allows

1. **A source behind every word:** any task, decision or answer opens the sentence it came from.
2. **AI access passport:** the user decides which workspace Claude sees, reviews the read log, and revokes access in one tap.
3. **Decision changed (if time allows):** "On Sunday you agreed on 50,000, and today someone said 65,000", with both sources side by side. This does not start until every P0 item is done.

Most of the work for the first two is already needed for accuracy and MCP, so they earn innovation points for little extra effort.

---

## 10. Who does what

These roles are a proposal. If you are stronger in another area, we swap before 3 PM.

| Person | Responsibility |
|---|---|
| **Alaa** | Backend, AI and MCP, integration, and decisions on what to cut |
| **Ahmed** | Mobile app: recording, upload, splitting and screens |
| **Mina** | Builds and signing, web pages, design, testing and store files |

**Working rules:**
- We agree on the schema and API first. After that, everyone works on sample data without waiting for the others.
- We merge every 3 to 4 hours, and `main` always works.
- **All code is written with Claude Code.** If several Claude sessions run at once, each has its own folder and branch: one for backend and MCP, one for mobile, one for web and documents.
- **Claude writes, and the team tests on devices.** Nothing counts as done until it has been tried on a real phone.
- `PLAN.md` is the reference. Every change to the plan is written there first.
- The repo is **private**. A public repo gives free macOS builds but shows our work to the other teams.

---

## 11. Hour-by-hour schedule

### Tuesday: remove the big risks

| Time | Alaa | Ahmed | Mina |
|---|---|---|---|
| 13:50 – 15:00 | Send the questions, fix the decisions and schema | Expo project, Android setup | Service accounts, repo, first iOS build |
| 15:00 – 18:00 | Egyptian transcription test, MCP sign-in test from Claude | 30-minute recording with the screen locked | Follow the iOS build, visual identity, 3 core screens |
| **18:00** | **Gate 1** | | |
| 18:00 – 00:00 | Transcribe, analyze, index | Record, upload, session screen | Sign-in, onboarding, consent screens |
| 00:00 – 06:30 | Sleep | Sleep | Sleep |

**Gate 1: if a test fails**

| What failed | Fallback |
|---|---|
| iOS does not build on EAS | GitHub Actions on macOS, about 6 attempts assuming 30 minutes per build |
| Background recording stops | Another library, or a native module |
| Egyptian is weak | A model trained on Arabic, or present it as it is |
| OAuth does not connect to Claude | Check the metadata first. This is a mandatory condition, so Alaa focuses on it fully |

### Wednesday: checkpoint, then completion

| Time | Goal |
|---|---|
| 06:30 – 11:00 | Connect the whole flow on a real phone |
| 11:00 – 12:00 | Rehearsal, and a backup video of the flow |
| **12:00** | **Checkpoint:** record → transcribe → summary and tasks → a question answered with a source |
| 12:00 – 18:00 | Search, tasks, workspaces, file upload, and the four MCP tools |
| 18:00 – 23:00 | Suggestions, AI access screen, account deletion, isolation and accuracy tests |
| **23:00** | **Feature freeze. Fixes only after this** |
| 23:00 – 00:00 | Candidate builds for both platforms, building while the team sleeps |

### Thursday: submission

| Time | Goal |
|---|---|
| 00:00 – 05:00 | Sleep |
| 05:00 – 07:00 | Test the builds on devices, and fix blocking defects only |
| **07:00** | **Last moment to start a final build** |
| 07:00 – 09:30 | Screenshots, documents, and a clean clone built from the README |
| 09:30 – 10:30 | Final checklist review and sending |
| 10:30 – 12:00 | Buffer for email and attachment problems |

Large files go as a link, because email will probably reject the size of the builds. We confirm that Moody and Andrew can open it.

### Friday to Tuesday

Two pitch rehearsals a day. We also check that the server is running and that the quota is not used up before the pitch.

---

## 12. How we make the deadline

### Out of scope from now
We do not start on these, and no condition requires them:
- Live transcription while recording
- Telling speakers apart
- Calendar and email connections
- A fully on-device mode
- Inviting members to a business workspace
- Light and dark themes. One polished dark theme that matches the icon

### Shortcuts that save time
1. **One demo data set for everything:** the same 8 to 10 sessions serve the judges, the accuracy test, the screenshots and the pitch.
2. **Upload before recording:** we connect the whole flow with an uploaded file first, and recording joins the same flow. If recording is late, the AI work does not wait.
3. **Only two suggestion rules:** an overdue commitment, and a decision with no follow-up. Plain SQL.
4. **Written content is done today:** the privacy policy, terms and store text do not depend on a finished app.
5. **We follow Supabase's official example** for MCP and OAuth, and do not write OAuth ourselves.

### If we are still behind, we cut in this order
1. Detecting changed decisions
2. Animations
3. AI wording for suggestions, keeping fixed text

**Never cut:** the 10 conditions, the P0 items in section 4, and the four MCP tools.

---

## 13. Main risks

| Risk | Likelihood | Response |
|---|---|---|
| No paid Apple account | Medium | Ask Moody now. The fallback is a simulator build if they accept it |
| The EAS queue is slow | High | First build today, and candidate builds before sleeping |
| The quota runs out during judging | Medium | Per-user limits, Groq as backup, and ready demo data |
| A recording is lost | Medium | Saved on the device first, and deleted only after successful transcription |
| Confirmation emails do not arrive | High without SMTP | The company's SMTP |
| The team gets tired and makes mistakes | High | The sleep in the schedule is not optional |
| Stores reject the app | Low | Account deletion inside the app, and AI providers disclosed by name |

With email sign-in only and no Google sign-in, we probably do not need Sign in with Apple. We confirm this against section 4.8 of Apple's guidelines.

---

## 14. Submission checklist

- [ ] Signed AAB and APK, with the APK installed and tested on a clean device
- [ ] iOS build, depending on Moody's reply
- [ ] Complete source with no secret keys
- [ ] `README` and `INSTALL` tested from a clean clone
- [ ] `ARCHITECTURE.md` with a diagram
- [ ] `MCP_SETUP.md` with steps and images
- [ ] `COSTS.md` proving zero cost
- [ ] Privacy policy and terms in the app and on the web
- [ ] A 1024 px PNG icon with no transparency, screenshots for both platforms, and store text in Arabic and English
- [ ] A demo account for judges with ready data, and a second account for the isolation test
- [ ] Accuracy and isolation test results
- [ ] A backup demo video
- [ ] The email to moody@stitchers.ai and andrew@stitchers.ai

---

## 15. Build machine status

| Item | Status |
|---|---|
| Node 24, Git, GitHub CLI, Docker, ffmpeg, adb | Installed |
| Android SDK | Missing. It will be installed on E |
| JDK | Ready: `JAVA_HOME` points to JDK 17. The `java` command itself opens 25, and Gradle uses `JAVA_HOME` |
| Disk space | Only 20 GB free on C, and 212 GB on E. The SDK and Gradle cache go on E |
| GitHub account | Signed in as `ghalimina`. We confirm it is the right account before creating the repo |
| Android builds | Local with Gradle, so they do not use the EAS quota |
| iOS builds | Impossible locally on Windows, so they need the cloud |

---

## 16. Pitch and demo

The contest message does not give a pitch length, so we ask about it in section 2. This script assumes five minutes:

| Time | Content |
|---|---|
| 0:00 – 0:45 | The problem: decisions and commitments get lost, and people do not want a bot in the meeting |
| 0:45 – 3:30 | A short recording, then a summary and a task that opens its original sentence, then a trick question the app refuses, then Claude connected to the business workspace only |
| 3:30 – 4:30 | The 30-question test result, zero cost, and builds for both platforms |
| 4:30 – 5:00 | Closing |

**What we do not say:**
- "0% hallucination" before the test shows it. If it does, we say "0 out of 30 in our test".
- "SHA-256 proves the audio was deleted". A hash does not prove deletion. We show the deletion time, and the server checks that the file no longer exists.
- "Cloudflare keeps nothing". They say they do not retain content once it is no longer needed, and they do log operational data such as sizes and times.

---

## 17. Sources

- [TwinMind](https://twinmind.com) and its [App Store page](https://apps.apple.com/us/app/id6504585781)
- [Groq limits](https://console.groq.com/docs/rate-limits) and [Groq data handling](https://console.groq.com/docs/your-data)
- [Workers AI pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/) and [data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)
- [Gemini API terms](https://aistudio.google.com/docs/terms)
- [Supabase OAuth for MCP](https://supabase.com/docs/guides/auth/oauth-server/mcp-authentication), [deploying MCP](https://supabase.com/docs/guides/ai-tools/byo-mcp), [function limits](https://supabase.com/docs/guides/functions/limits) and [emails](https://supabase.com/docs/guides/auth/auth-smtp)
- [Claude connector sign-in requirements](https://claude.com/docs/connectors/building/authentication)
- [Expo pricing](https://expo.dev/pricing) and [expo-audio](https://docs.expo.dev/versions/latest/sdk/audio/)
- [GitHub Actions billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)
- [Apple review guidelines](https://developer.apple.com/app-store/review/guidelines/)
- Whisper accuracy on dialects: [Zero-Shot Context-Aware ASR](https://arxiv.org/pdf/2511.18774) and [Casablanca](https://arxiv.org/pdf/2410.04527)
