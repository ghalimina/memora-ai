// Makes the two speech libraries in ../src/main/jniLibs. Needed only when the model code changes.
//   node build.mjs <CrispASR v0.8.61 folder> <its ggml folder, commit b2c04a7> <Android NDK r28c folder> [work folder]
// One library is for phones since about 2018, the other uses faster instructions of phones since about 2022.
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { constants, tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const [crisp, ggml, ndk, work = join(tmpdir(), "memora-speech")] = process.argv.slice(2);
const here = dirname(fileURLToPath(import.meta.url)), libs = join(here, "../src/main/jniLibs/arm64-v8a");
const host = join(ndk, "toolchains/llvm/prebuilt"), bin = join(host, readdirSync(host)[0], "bin"), exe = process.platform === "win32" ? ".exe" : "";
const g = join(ggml, "src"), cpu = join(g, "ggml-cpu"), c = join(crisp, "src");
const sources = [
  ...["ggml.c", "ggml.cpp", "ggml-alloc.c", "ggml-backend.cpp", "ggml-backend-meta.cpp", "ggml-backend-reg.cpp", "ggml-backend-dl.cpp", "ggml-opt.cpp", "ggml-threading.cpp", "ggml-quants.c", "gguf.cpp"].map((f) => join(g, f)),
  ...["ggml-cpu.c", "ggml-cpu.cpp", "repack.cpp", "hbm.cpp", "quants.c", "traits.cpp", "amx/amx.cpp", "amx/mmq.cpp", "tiled/tiled.cpp", "tiled/tiled-kernel.cpp", "binary-ops.cpp", "unary-ops.cpp", "vec.cpp", "ops.cpp", "llamafile/sgemm.cpp", "arch/arm/quants.c", "arch/arm/repack.cpp"].map((f) => join(cpu, f)),
  ...["cohere_v2.cpp", "align.cpp", "core/gguf_loader.cpp", "core/mel.cpp"].map((f) => join(c, f)),
  join(here, "phone_speech.cpp"),
];
const kinds = { memora_speech: "armv8.2-a+dotprod+fp16", memora_speech_i8mm: "armv8.2-a+dotprod+fp16+i8mm" };

mkdirSync(libs, { recursive: true });
mkdirSync(join(work, "gen"), { recursive: true });
writeFileSync(join(work, "gen/ggml-version.h"), '#pragma once\n#define GGML_VERSION "1.0.0"\n#define GGML_COMMIT "b2c04a7"\n#define GGML_VERSION_MAJOR (1)\n#define GGML_VERSION_MINOR (0)\n#define GGML_VERSION_PATCH (0)\n');
writeFileSync(join(work, "gen/exports.txt"), "{ global: Java_*; local: *; };\n");

/** Runs with low priority, so the computer stays usable. */
const run = (tool, args) => new Promise((ok, bad) => {
  const p = spawn(join(bin, tool + exe), args, { stdio: "inherit" });
  import("node:os").then((os) => { try { os.setPriority(p.pid, constants.priority.PRIORITY_LOW); } catch { /* it already ended */ } });
  p.on("error", bad);
  p.on("exit", (code) => (code ? bad(new Error(`${tool} failed on ${args.at(-1)}`)) : ok()));
});
const time = (f) => { try { return statSync(f).mtimeMs; } catch { return 0; } };

const jobs = [], objects = {};
for (const [name, march] of Object.entries(kinds)) {
  mkdirSync(join(work, name), { recursive: true });
  objects[name] = sources.map((src, i) => {
    const out = join(work, name, `${i}-${basename(src)}.o`), plain = src.endsWith(".c");
    if (time(out) < time(src)) jobs.push(["clang" + (plain ? "" : "++"), ["--target=aarch64-linux-android24", plain ? "-std=c11" : "-std=c++20", "-O3", "-DNDEBUG", `-march=${march}`, "-fPIC",
      "-fvisibility=hidden", "-ffunction-sections", "-fdata-sections", "-w", "-D_GNU_SOURCE", "-DGGML_USE_CPU_REPACK", "-DGGML_USE_LLAMAFILE", "-DGGML_USE_CPU", "-DGGML_USE_OPENMP", "-fopenmp", // without OpenMP, threads that wait for a busy core made it many times slower
      ...[join(work, "gen"), join(ggml, "include"), g, cpu, c, join(crisp, "include")].map((d) => `-I${d}`), "-o", out, "-c", src]]);
    return out;
  });
}
console.log(`${jobs.length} files to compile`);
await Promise.all([0, 1].map(async () => { for (let j; (j = jobs.shift());) await run(...j); }));
for (const name of Object.keys(kinds)) {
  const out = join(libs, `lib${name}.so`);
  await run("clang++", ["--target=aarch64-linux-android24", "-shared", "-static-libstdc++", "-fopenmp", "-static-openmp", "-Wl,--gc-sections", "-Wl,-z,max-page-size=16384", "-Wl,-z,defs", "-Wl,--build-id=none", "-s",
    `-Wl,--version-script=${join(work, "gen/exports.txt")}`, `-Wl,-soname,lib${name}.so`, "-o", out, ...objects[name], "-llog", "-lm", "-ldl"]);
  console.log(out, statSync(out).size);
}
