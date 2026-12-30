# Costs

**The project is designed to run at zero added cost.** Every service below is used on its free plan, with no payment card attached. When a free limit is reached the work waits. Nothing is ever billed.

| Service | Used for | Free limit we plan around | At the limit |
| --- | --- | --- | --- |
| Supabase | Sign-in, database, files, server functions | 500 MB database, 1 GB files | We delete old demo data |
| The user's phone | Speech to text, with an open model that the user can download | None. It needs 4 GB of memory and 339 MB of space | The server does it |
| Hugging Face | The download of that model | Free, without an account | The server does it |
| Our own laptop | Speech to text, with an open model | None. It must be on and online, and needs about 20 seconds for 35 seconds of speech | Cloudflare takes over |
| Cloudflare Workers AI | Backup speech to text, notes, answers, search | 10,000 neurons a day, reset at 2 AM Cairo | Groq takes over |
| Groq | Backup for speech and answers | 100 requests and 2 hours of audio a day | Our PC takes over if it is on, otherwise the job waits |
| Our own PC with a graphics card | Optional backup for everything, with open models | None | |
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

## Uploads

The phone sends uncompressed audio (WAV), because the speech program on our laptop reads it directly. One hour is about 115 MB. It is deleted after transcription, but audio kept with "Keep audio" fills the 1 GB of storage in about 9 hours of speech.

## What keeps usage low

- Silence is removed on the phone before anything is sent.
- A phone with the speech model sends text instead of audio, which uses none of the free speech allowance.
- A repeated question about unchanged notes is answered from a saved copy.
- The AI is not called when search finds nothing.
- Suggestions come from database rules, not AI.

## Not included

Publishing in the stores needs an Apple Developer account and a Google Play account. The team has not bought either one.

## Licences

The app is our own code. It uses open-source packages, listed in `package.json` and `apps/mobile/package.json`. Every AI model is open, and its licence allows commercial use:

| Model | Used for | Licence |
| --- | --- | --- |
| [Cohere Transcribe 2.0](https://huggingface.co/CohereLabs/cohere-transcribe-2.0) (compressed: [Q5_K](https://huggingface.co/cstr/cohere-transcribe-2.0-GGUF), run by [CrispASR](https://github.com/CrispStrobe/CrispASR), MIT) | Speech to text on our laptop | Apache 2.0 |
| [Cohere Transcribe 2.0 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano) (compressed: [Q5_K](https://huggingface.co/cstr/cohere-transcribe-2.0-nano-GGUF)) | Speech to text on the phone | Apache 2.0 |
| [Whisper large-v3-turbo](https://huggingface.co/openai/whisper-large-v3-turbo) | Backup speech to text | MIT |
| [Whisper large-v3](https://huggingface.co/openai/whisper-large-v3) | Backup speech to text on Groq, when it is switched on | Apache 2.0 |
| [Gemma 4](https://huggingface.co/google/gemma-4-26B-A4B-it) (26B on Cloudflare, E2B on our PC) | Notes and answers | Apache 2.0 |
| [gpt-oss-120b](https://huggingface.co/openai/gpt-oss-120b) | Notes and answers on Groq | Apache 2.0 |
| [bge-m3](https://huggingface.co/BAAI/bge-m3) | Search by meaning | MIT |
| [CAM++, from 3D-Speaker](https://www.modelscope.cn/models/iic/speech_campplus_sv_zh_en_16k-common_advanced) | Telling speakers apart, on the phone | Apache 2.0 |

The CAM++ file ships inside the app as `voice.onnx`. It is a changed copy: steps were added at the start so it accepts plain audio. It runs with ONNX Runtime (MIT).

The program for speech to text on the phone is in `apps/mobile/modules/memora-audio/speech`. `crispasr` comes from [CrispASR](https://github.com/CrispStrobe/CrispASR) 0.8.61 and `ggml` from its copy of [ggml](https://github.com/ggml-org/ggml). Both are MIT and have their licence files beside them. The files are unchanged, and the parts that phones do not need were left out. The app downloads the model itself only when the user asks, from one fixed version, and checks the file before using it.
