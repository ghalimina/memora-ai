# Costs

**The project is designed to run at zero added cost.** Every service below is used on its free plan, with no payment card attached. When a free limit is reached the work waits. Nothing is ever billed.

| Service | Used for | Free limit we plan around | At the limit |
| --- | --- | --- | --- |
| Supabase | Sign-in, database, files, server functions | 500 MB database, 1 GB files | We delete old demo data |
| Cloudflare Workers AI | Speech to text, notes, answers, search | 10,000 neurons a day, reset at 2 AM Cairo | Groq takes over |
| Groq | Backup for speech and answers | 100 requests and 2 hours of audio a day | Our PC takes over if it is on, otherwise the job waits |
| Our own PC | Second backup, with open models | None | |
| Cloudflare Pages | Consent page, privacy, terms | Free plan, on a free `pages.dev` address | |
| Expo EAS | Android builds | 15 builds a month | We build on our own computer |
| Codemagic | iOS builds | 250 Mac minutes a month, personal account | Builds stop until next month |
| GitHub | Private source code | Free plan | |

Limits were read from each provider's site on 29 December 2026 and can change.

## What one day covers

Estimated for Cloudflare alone, before real measurements:

| Work | Neurons |
| --- | --- |
| Turning 1 hour of audio into text | about 2,800 |
| Writing notes for that hour | about 240 |
| Preparing that hour for search | about 20 |
| One question | about 50 |

That is roughly 2.5 hours of audio and 50 questions a day. By default, each user can process 60 minutes of audio and ask 40 questions a day (`MAX_AUDIO_SECONDS_PER_DAY`, `MAX_QUESTIONS_PER_DAY`).

## What keeps usage low

- Silence is removed on the phone before anything is sent.
- A repeated question about unchanged notes is answered from a saved copy.
- The AI is not called when search finds nothing.
- Suggestions come from database rules, not AI.

## Not included

Publishing in the stores needs an Apple Developer account and a Google Play account. The team has not bought either one.

## Licences

The app is our own code. It uses open-source packages, listed in `package.json` and `apps/mobile/package.json`. Every AI model is open, and its licence allows commercial use:

| Model | Used for | Licence |
| --- | --- | --- |
| [Whisper large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | Speech to text | MIT |
| [Whisper large-v3](https://huggingface.co/openai/whisper-large-v3) | Speech to text on Groq, when it is switched on | Apache 2.0 |
| [Gemma 4](https://huggingface.co/google/gemma-4-26B-A4B-it) (26B on Cloudflare, E2B on our PC) | Notes and answers | Apache 2.0 |
| [gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b) | Notes and answers on Groq | Apache 2.0 |
| [bge-m3](https://huggingface.co/BAAI/bge-m3) | Search by meaning | MIT |
| [CAM++, from 3D-Speaker](https://www.modelscope.cn/models/iic/speech_campplus_sv_zh_en_16k-common_advanced) | Telling speakers apart, on the phone | Apache 2.0 |

The CAM++ file ships inside the app as `voice.onnx`. It is a changed copy: steps were added at the start so it accepts plain audio. It runs with ONNX Runtime (MIT).
