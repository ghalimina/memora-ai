# MEMORA AI

Records the conversations you choose, writes the notes, decisions and tasks, and answers questions only from what was really said. Every item opens the sentence it came from. AI assistants can connect through a read-only MCP server.

| Folder | What it is |
| --- | --- |
| `apps/mobile` | The iOS and Android app (Expo). `modules/memora-audio` measures and cuts audio on the phone, tells voices apart, and can turn speech into text |
| `apps/web` | Static site: assistant consent page, privacy policy, terms |
| `supabase` | Database with its access rules, and the server functions, including the MCP server |
| `local-ai` | Optional backup AI on our own PC |
| `content` | Privacy policy and terms, shared by the app and the site |
| `evals` | Demo conversations and the accuracy test |
| `store` | Icon draft and store text in both languages |
| `docs` | [Architecture](docs/ARCHITECTURE.md), [install](docs/INSTALL.md), [connect Claude](docs/MCP_SETUP.md), [costs](docs/COSTS.md) |

## Check it

Needs Node 24. Chrome is needed for the last two.

```
npm install
npm test                                      # database rules, pipeline, functions, MCP
npx tsc -p .
node --test apps/web/consent.test.mjs         # consent page in a real browser
```

The browser test looks for Chrome in its usual Windows place. On Linux or Mac, put its path in `CHROME`. The `clean-build` workflow in GitHub Actions runs all of this, and the Android build, on an empty computer.

The app walkthrough runs the real database rules and functions locally, with sign-in, storage and AI answers simulated. It needs [PostgREST 13](https://github.com/PostgREST/postgrest/releases) and a web build of the app. On Windows, PostgREST also needs `libpq.dll` on the PATH, which comes with PostgreSQL:

```
cd apps/mobile && npm install
EXPO_PUBLIC_SUPABASE_URL=http://127.0.0.1:54999 EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=x npx expo export -p web
cd ../.. && POSTGREST=/path/to/postgrest node --test apps/mobile/e2e/app.test.ts
```

The accuracy test asks 30 questions about invented conversations. It needs the real server, and a demo account that already exists:

```
node --env-file=.env evals/run.ts fill        # once
node --env-file=.env evals/run.ts ask         # writes evals/RESULTS.md
```

Two more scripts use the same web build. Both need `ffmpeg` and Chrome:

| Script | What it makes |
| --- | --- |
| `apps/mobile/e2e/record-demo.ts` | A demo video from a sound file, with real models from `local-ai` |
| `apps/mobile/e2e/store-shots.ts` | Store screenshots in both languages, from a filled demo account |

Two workflows in GitHub Actions check speech to text on the phone. `phone-speech` records on a virtual Android phone, writes the text without internet, and fails if any audio leaves the phone. `speech-program` builds the same program for iPhones and tries it on an ARM computer and on a Mac.

`local-ai/speech.ts` turns speech into text on a Windows laptop without a graphics card. Put `crispasr.exe` and its DLLs (the `windows-x86_64-cpu` file from [CrispASR 0.8.61](https://github.com/CrispStrobe/CrispASR/releases/tag/v0.8.61)) and [`cohere-transcribe-2-q5_k.gguf`](https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF) in `.local/speech`, install the latest Microsoft Visual C++ Redistributable, and run `node local-ai/speech.ts`.

The rest of `local-ai` runs the backup models on a Windows PC with an NVIDIA card: install `local-ai/requirements.txt`, put [Ollama](https://github.com/ollama/ollama/releases) in `.local/ollama`, start `local-ai/start.ps1`, then run `local-ai/setup.ps1` once in another window. It downloads about 6 GB.

## Set it up

1. Copy `.env.example` to `.env` and fill it in. Never commit it.
2. Website: `node --env-file=.env apps/web/build.mjs`, then `npx wrangler pages deploy apps/web/dist --project-name <name> --branch main`. Pick a name whose `pages.dev` address is free: `memora-ai` is already used by another site.
3. In `supabase/config.toml`, set `site_url` to the website's address, without a slash at the end.
4. Server:
   ```
   npx supabase login
   npx supabase link --project-ref <ref>
   npx supabase db push
   npx supabase config push
   npx supabase secrets set --env-file .env.functions
   npx supabase functions deploy
   ```
   `.env.functions` holds only the AI settings from `.env`.
5. App: copy `apps/mobile/.env.example` to `apps/mobile/.env`, then `npx eas-cli build --profile preview -p android`.
   Building for iOS also needs CMake (`brew install cmake`). iOS is built on Codemagic with `codemagic.yaml`: connect the repository to a personal account without billing, add the three app settings to a variable group named `memora`, and start "iOS simulator" by hand. "iOS release" builds the app for real iPhones, unsigned. Signing it needs an Apple Developer account. "Android APK" in the same file builds Android without an Expo account.
6. Check the result from outside: `node scripts/check-live.mjs https://<ref>.supabase.co https://<name>.pages.dev`.
7. Claude: Settings, Connectors, add a custom connector with `https://<ref>.supabase.co/functions/v1/mcp`.
