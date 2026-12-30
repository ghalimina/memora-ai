"""Backup AI server on our own PC: Whisper here, chat and embeddings through Ollama.

Speaks the OpenAI format, listens on 127.0.0.1 only, and requires a token on every call.
Audio is held in memory and is never written to disk or logged.
"""
import asyncio
import hmac
import io
import os
import site
import sys

# The NVIDIA DLLs come from pip packages, so Windows has to be told where they are.
if sys.platform == "win32":
    for base in site.getsitepackages():
        for lib in ("cublas", "cudnn"):
            d = os.path.join(base, "nvidia", lib, "bin")
            if os.path.isdir(d):
                os.add_dll_directory(d)
                os.environ["PATH"] = d + os.pathsep + os.environ["PATH"]

import av
import httpx
from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from faster_whisper import WhisperModel

# PyAV 19 removed an option that faster-whisper 1.2.1 still passes, and without this every file is refused.
_open = av.open
av.open = lambda *args, metadata_errors=None, **options: _open(*args, **options)

TOKEN = os.environ["LOCAL_AI_TOKEN"]
if len(TOKEN) < 32:
    raise SystemExit("LOCAL_AI_TOKEN must be at least 32 characters")
OLLAMA = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434")
MODELS = {os.environ.get("LOCAL_CHAT_MODEL", "gemma4-text"), "bge-m3"}
DEVICE = os.environ.get("WHISPER_DEVICE", "cuda")
MAX_AUDIO = 25 * 1024 * 1024
MAX_JSON = 2 * 1024 * 1024

whisper = WhisperModel("large-v3-turbo", device=DEVICE, compute_type="int8_float16" if DEVICE == "cuda" else "int8")
busy = asyncio.Lock()  # one job at a time: the card has 4 GB


def auth(authorization: str = Header(default="")):
    if not hmac.compare_digest(authorization.encode(), f"Bearer {TOKEN}".encode()):
        raise HTTPException(401, "unauthorized")


app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None, dependencies=[Depends(auth)])


@app.get("/health")
async def health():
    return {"ok": True, "whisper": DEVICE}


def run_whisper(data: bytes, language: str | None, prompt: str | None):
    if not whisper.model.model_is_loaded:
        whisper.model.load_model()
    segments, info = whisper.transcribe(
        io.BytesIO(data), language=language or None, initial_prompt=prompt or None,
        vad_filter=True, condition_on_previous_text=False,
    )
    out = [{"start": s.start, "end": s.end, "text": s.text.strip()} for s in segments]
    return {"text": " ".join(s["text"] for s in out), "language": info.language, "duration": info.duration, "segments": out}


@app.post("/v1/audio/transcriptions")
async def transcriptions(file: UploadFile = File(...), language: str | None = Form(None), prompt: str | None = Form(None)):
    data = await file.read(MAX_AUDIO + 1)
    if len(data) > MAX_AUDIO:
        raise HTTPException(413, "file over 25 MB")
    async with busy:
        try:
            return await asyncio.to_thread(run_whisper, data, language, prompt)
        except Exception as e:
            print("transcription failed:", type(e).__name__, file=sys.stderr)
            raise HTTPException(422, "could not transcribe this file")


async def forward(request: Request, path: str):
    if int(request.headers.get("content-length") or MAX_JSON + 1) > MAX_JSON:
        raise HTTPException(413, "request too large")
    body = await request.json()
    if not isinstance(body, dict) or body.get("model") not in MODELS:
        raise HTTPException(400, "model not allowed")
    body["stream"] = False
    async with busy, httpx.AsyncClient(timeout=130) as client:
        try:
            if whisper.model.model_is_loaded:  # makes room for the other models, which are slow when they only half fit. It waits in RAM, so it is back in seconds
                await asyncio.to_thread(whisper.model.unload_model, True)
            r = await client.post(OLLAMA + path, json=body)
        except httpx.HTTPError:
            raise HTTPException(503, "model server unavailable")
    if r.status_code != 200:
        raise HTTPException(502, "model error")
    return r.json()


@app.post("/v1/chat/completions")
async def chat(request: Request):
    return await forward(request, "/v1/chat/completions")


@app.post("/v1/embeddings")
async def embeddings(request: Request):
    return await forward(request, "/v1/embeddings")
