import { mkdtemp, rm, mkdir, copyFile, stat, rename } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fixture } from "./fixture";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
if (process.platform !== "darwin")
  throw Error("Native benchmark requires macOS");
async function build(command: string[], env = process.env) {
  const proc = Bun.spawn(command, {
    env,
    stdout: "inherit",
    stderr: "inherit",
  });
  if ((await proc.exited) !== 0) throw Error("Build failed");
}
const results = "bench/results",
  binary = results + "/kern-bench";
await mkdir(results, { recursive: true });
if (!process.argv.includes("--reuse")) {
  await build(["bun", "run", "build"], { ...process.env, VITE_BENCH: "1" });
  await build(["cargo", "build", "--release", "--features", "bench"]);
  await copyFile("target/release/kern", binary);
  if (!process.argv.includes("--dev")) {
    await build(["bun", "run", "build"], { ...process.env, VITE_BENCH: "0" });
    await build(["cargo", "build", "--release"]);
  }
}
const folder = await mkdtemp(join(tmpdir(), "kern-bench-"));
for (let i = 0; i < 20; i++)
  await Bun.write(
    join(folder, "plan-" + String(i).padStart(2, "0") + ".md"),
    fixture(i),
  );
function processes() {
  const output = Bun.spawnSync([
    "ps",
    "-axo",
    "pid,rss,time,comm",
  ]).stdout.toString();
  return output
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => {
      const [pid, rss, time, ...rest] = line.trim().split(/\s+/);
      const cpu = time.split(":").reduce((acc, n) => acc * 60 + Number(n), 0);
      return {
        pid: Number(pid),
        rss: Number(rss) / 1024,
        cpu,
        name: rest.join(" "),
      };
    });
}
const prior = new Set(processes().map((p) => p.pid));
let observed: Set<number> | undefined;
const start = performance.now();
const proc = spawn("./" + binary, [], {
  env: { ...process.env, KERN_FIXTURE: folder },
  stdio: ["ignore", "pipe", "inherit"],
});
const timeout = setTimeout(() => {
  proc.kill();
  console.error("Benchmark timed out");
}, 90000);
const raw: Record<string, any> = {};
function sample() {
  const ps = processes().filter(
    (p) =>
      (!observed || observed.has(p.pid)) &&
      !prior.has(p.pid) &&
      (/com.apple.WebKit.(WebContent|Networking|GPU)$/.test(p.name) ||
        p.pid === proc.pid),
  );
  if (!observed && ps.some((p) => p.name.endsWith(".WebContent")))
    observed = new Set(ps.map((p) => p.pid));
  return {
    time: performance.now(),
    web: ps
      .filter((p) => p.name.endsWith(".WebContent"))
      .reduce((s, p) => s + p.rss, 0),
    total: ps.reduce((s, p) => s + p.rss, 0),
    cpu: ps.reduce((s, p) => s + p.cpu, 0),
    ps,
  };
}
try {
  for await (const line of createInterface({ input: proc.stdout })) {
    if (!line.startsWith("KERN_BENCH ")) {
      console.log(line);
      continue;
    }
    const data = JSON.parse(line.slice(11));
    if (data.error) throw Error(data.error);
    if (data.stage === "ready") raw.cold = performance.now() - start;
    raw[data.stage] = { ...data, sample: sample() };
    console.log(data.stage, raw[data.stage].sample.total, "MiB");
    const target = join(folder, "plan-01.md");
    if (data.stage === "replace" || data.stage === "external") {
      const text =
        data.stage === "replace"
          ? "- [ ] agent update\n\n" + fixture(1)
          : "# Agent revision";
      await Bun.write(target + ".tmp", text);
      await rename(target + ".tmp", target);
    }
    if (data.stage === "checkbox")
      raw.persisted = (await Bun.file(target).text()).startsWith(
        "- [x] agent update",
      );
    if (data.stage === "done") {
      raw.preserved = (await Bun.file(target).text()) === "# Agent revision";
      break;
    }
  }
} finally {
  clearTimeout(timeout);
  proc.kill();
  await rm(folder, { recursive: true, force: true });
  await Bun.write(
    results + (raw.done ? "/raw.json" : "/incomplete.json"),
    JSON.stringify(raw, null, 2),
  );
}
if (
  !raw.stress ||
  !raw.end?.sample.web ||
  raw.end.sample.cpu < raw.idle.sample.cpu ||
  !raw.ready.focus ||
  !raw.one.sample.web
)
  throw Error(
    "Missing samples. Keep Kern visible and inspect bench/results/ for the last completed stage.",
  );
const pct = (x: number[], p: number) =>
  x.toSorted((a, b) => a - b)[Math.ceil(p * x.length) - 1];
const gaps = (x: number[]) => x.slice(1).map((n, i) => n - x[i]);
const period = pct(gaps(raw.stress.frameTimes), 0.5);
function stats(times: number[]) {
  const intervals = gaps(times);
  return {
    fps: (1000 * intervals.length) / (times.at(-1)! - times[0]),
    drops: intervals.reduce(
      (s, n) => s + Math.max(0, Math.round(n / period) - 1),
      0,
    ),
  };
}
const scroll = stats(raw.stress.scroll),
  resize = stats(raw.stress.resize);
const idle =
  ((raw.end.sample.cpu - raw.idle.sample.cpu) * 100000) /
  (raw.end.sample.time - raw.idle.sample.time);
const peak = (key: string) =>
  Math.max(
    ...["ready", "one", "keys", "twenty", "stress", "idle", "end"]
      .map((k) => raw[k])
      .map((v) => v.sample[key]),
  );
const rows: Record<string, Record<string, string>> = {};
function metric(label: string, n: number, unit: string, max: number) {
  rows[label] = {
    value: n.toFixed(2) + " " + unit,
    budget: max === 0 ? "0" : "< " + max,
    result: max === 0 ? (n === 0 ? "PASS" : "MISS") : n < max ? "PASS" : "MISS",
  };
}
metric("Cold process to cursor", raw.cold, "ms", 250);
metric("Key to next rAF p50", pct(raw.keys.keys, 0.5), "ms", 8);
metric("Key to next rAF p99", pct(raw.keys.keys, 0.99), "ms", 16);
metric("Restore editor mean", raw.twenty.mean, "ms", 2);
metric("Restore editor p50", pct(raw.twenty.restore, 0.5), "ms", 2);
metric("Restore editor p99", pct(raw.twenty.restore, 0.99), "ms", 2);
metric("Scroll " + scroll.fps.toFixed(1) + " fps", scroll.drops, "drops", 0);
metric("Resize " + resize.fps.toFixed(1) + " fps", resize.drops, "drops", 0);
metric("Idle CPU", idle, "%", 0.5);
for (const stage of ["one", "twenty"])
  metric("RSS " + stage + " file(s)", raw[stage].sample.total, "MiB", 100);
metric("Peak sampled WebContent", peak("web"), "MiB", 80);
metric("Peak sampled total", peak("total"), "MiB", 100);
metric(
  "Release executable",
  (await stat("target/release/kern")).size / 1e6,
  "MB",
  15,
);
console.table(rows);
console.log(
  "Refresh period",
  period,
  "ms. Input uses synthetic keydown + actual text insertion to next rAF. Display scanout and Dock motion require external measurement.",
);
await Bun.write(results + "/table.json", JSON.stringify(rows, null, 2));
if (raw.one.cards !== 35 || !raw.one.highlighted) {
  console.error(
    "Code card verification failed",
    raw.one.cards,
    raw.one.highlighted,
  );
  process.exitCode = 1;
}
if (
  !raw.checkbox?.reloaded ||
  !raw.checkbox.stable ||
  !raw.persisted ||
  !raw.done?.conflict ||
  !raw.preserved
) {
  console.error(
    "Live file test failed",
    raw.checkbox,
    raw.persisted,
    raw.done,
    raw.preserved,
  );
  process.exitCode = 1;
} else
  console.log(
    "Passed external reload, stable scroll, atomic checkbox and dirty conflict checks",
  );
if (Object.values(rows).some((r) => r.result === "MISS")) process.exitCode = 1;
