import { spawnSync } from "node:child_process";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ProblemJson } from "../schemas.js";
import { emitProgress } from "../events.js";
import { javaStubFromSnippet } from "../fetch/leetcode.js";
import { slugPaths, writeFileAtomic } from "../paths.js";
import { computeValidationInputsHash } from "./freshness.js";

export type TestSummary = { run: number; failures: number; errors: number; skipped: number };
export type TestCaseResult = {
  name: string;
  className: string;
  status: "passed" | "failed" | "error" | "skipped";
  message?: string;
  timeMs?: number;
};
export type PhaseResult = {
  exitCode: number;
  summary: TestSummary | null;
  /** Full cleaned Maven output. */
  output: string;
  /** Output lines worth showing in the video terminal. */
  keyLines: string[];
  /** Per-test results parsed from target/surefire-reports/TEST-*.xml (absent in older validation.json). */
  tests?: TestCaseResult[];
};
export type ValidationResult = {
  slug: string;
  jdkHome: string;
  ranAt: string;
  testClass: string;
  red: PhaseResult;
  green: PhaseResult;
  ok: boolean;
  problems: string[];
  /** sha256 of Solution.java + SolutionTest.java + problem.javaCode; used to detect stale validation. */
  inputsHash?: string;
};

export function findJdk(): string {
  const candidates: string[] = [];
  if (process.env.JDK_HOME) candidates.push(process.env.JDK_HOME);
  if (process.env.JAVA_HOME) candidates.push(process.env.JAVA_HOME);
  const jdksDir = path.join(os.homedir(), ".jdks");
  if (existsSync(jdksDir)) {
    const entries = readdirSync(jdksDir);
    candidates.push(
      ...entries
        .filter((e) => /^[a-z]+-?21/i.test(e))
        .sort()
        .reverse()
        .map((e) => path.join(jdksDir, e)),
    );
  }
  if (process.platform === "win32") {
    candidates.push("C:/Program Files/Java/jdk-21", "C:/Program Files/Eclipse Adoptium/jdk-21");
  } else {
    const linuxJvm = "/usr/lib/jvm";
    if (existsSync(linuxJvm)) {
      candidates.push(
        ...readdirSync(linuxJvm)
          .filter((e) => /21/.test(e))
          .sort()
          .reverse()
          .map((e) => path.join(linuxJvm, e)),
      );
    }
    candidates.push(
      "/usr/lib/jvm/java-21-openjdk-amd64",
      "/usr/lib/jvm/java-21-openjdk",
      "/usr/lib/jvm/temurin-21-jdk-amd64",
      "/opt/homebrew/opt/openjdk@21",
      "/usr/local/opt/openjdk@21",
    );
  }
  const javac = process.platform === "win32" ? "javac.exe" : "javac";
  for (const c of candidates) {
    if (c && existsSync(path.join(c, "bin", javac))) return path.normalize(c);
  }
  throw new Error("JDK 21 not found. Set JDK_HOME/JAVA_HOME or install JDK 21 (e.g. openjdk-21-jdk on Linux).");
}

const ANSI_ESCAPE_RE = new RegExp(`${String.fromCharCode(27)}\\[[0-9;]*m`, "g");

function stripAnsi(s: string): string {
  return s.replace(ANSI_ESCAPE_RE, "");
}

function decodeXml(s: string): string {
  return s
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseXmlAttrs(source: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const re = /([\w:.-]+)\s*=\s*"([^"]*)"/g;
  for (const m of source.matchAll(re)) attrs[m[1]!] = decodeXml(m[2] ?? "");
  return attrs;
}

/** Parse Surefire XML (`TEST-*.xml`) into per-test results. Pure function for tests. */
export function parseSurefireXml(xml: string): TestCaseResult[] {
  const tests: TestCaseResult[] = [];
  const testcaseRe = /<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g;
  for (const m of xml.matchAll(testcaseRe)) {
    const attrs = parseXmlAttrs(m[1] ?? "");
    const body = m[2] ?? "";
    const timeMs = attrs.time !== undefined && Number.isFinite(Number(attrs.time)) ? Math.round(Number(attrs.time) * 1000) : undefined;
    let status: TestCaseResult["status"] = "passed";
    let message: string | undefined;
    const problem = /<(failure|error|skipped)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/\1>)/.exec(body);
    if (problem) {
      const kind = problem[1];
      const problemAttrs = parseXmlAttrs(problem[2] ?? "");
      status = kind === "skipped" ? "skipped" : kind === "failure" ? "failed" : "error";
      const bodyMessage =
        (problem[3] ?? "")
          .replace(/<[^>]+>/g, " ")
          .split(/\r?\n/)
          .map((l) => l.trim())
          .find(Boolean) || "";
      const rawMessage = problemAttrs.message || bodyMessage;
      const typeName = problemAttrs.type;
      const combined = rawMessage && typeName && !rawMessage.includes(typeName) ? `${typeName}: ${rawMessage}` : rawMessage;
      if (combined) message = combined.slice(0, 500);
    }
    const result: TestCaseResult = {
      name: attrs.name ?? "",
      className: attrs.classname ?? "",
      status,
      ...(message ? { message } : {}),
      ...(timeMs !== undefined ? { timeMs } : {}),
    };
    tests.push(result);
  }
  return tests;
}

function readSurefireReports(workDir: string): TestCaseResult[] {
  const reportsDir = path.join(workDir, "target", "surefire-reports");
  if (!existsSync(reportsDir)) return [];
  const tests: TestCaseResult[] = [];
  for (const file of readdirSync(reportsDir).filter((f) => /^TEST-.*\.xml$/.test(f)).sort()) {
    try {
      tests.push(...parseSurefireXml(readFileSync(path.join(reportsDir, file), "utf8")));
    } catch {
      // Corrupt or incomplete report: fall back to stdout parsing in buildTimeline.
    }
  }
  return tests;
}

function parseSummary(output: string): TestSummary | null {
  const re = /Tests run:\s*(\d+),\s*Failures:\s*(\d+),\s*Errors:\s*(\d+),\s*Skipped:\s*(\d+)/g;
  let last: TestSummary | null = null;
  for (const m of output.matchAll(re)) {
    last = { run: Number(m[1]), failures: Number(m[2]), errors: Number(m[3]), skipped: Number(m[4]) };
  }
  return last;
}

function pickKeyLines(output: string, _phase: "red" | "green"): string[] {
  const lines = output.split(/\r?\n/).map((l) => l.replace(/\s+$/, ""));
  const picked: string[] = [];
  const push = (s: string) => {
    if (s && !picked.includes(s)) picked.push(s);
  };
  for (const l of lines) {
    if (/^\[ERROR\] Tests run:/.test(l)) push(l);
    else if (/<<< (FAILURE|ERROR)!/.test(l) && /SolutionTest/.test(l)) push(l);
    else if (/^\[INFO\] Tests run:/.test(l) && /SolutionTest/.test(l)) push(l);
    else if (/^\[INFO\] BUILD (SUCCESS|FAILURE)/.test(l)) push(l);
    else if (/^\[ERROR\] BUILD FAILURE/.test(l)) push(l);
    else if (/^(java\.lang\.|org\.opentest4j\.|org\.junit\.)/.test(l)) push(l);
  }
  // If the green run was quiet, synthesize nothing: the caller still has the raw output.
  return picked.slice(0, 14);
}

function runMaven(workDir: string, jdkHome: string, testClass: string): PhaseResult {
  if (!/^[A-Za-z_$][\w$]*$/.test(testClass)) throw new Error(`invalid test class name: ${JSON.stringify(testClass)}`);
  const env = {
    ...process.env,
    JAVA_HOME: jdkHome,
    PATH: `${path.join(jdkHome, "bin")}${path.delimiter}${process.env.PATH ?? ""}`,
  };
  const args = [`-Dtest=${testClass}`, "test", "-Dstyle.color=never", "--no-transfer-progress"];
  // On Windows `mvn` is `mvn.cmd`: Node >=18.20 refuses to spawn .cmd without a shell (EINVAL),
  // so go through cmd.exe explicitly; args are validated/quoted by Node and contain no shell metacharacters.
  const [cmd, spawnArgs] =
    process.platform === "win32"
      ? [process.env.ComSpec ?? "cmd.exe", ["/d", "/s", "/c", "mvn.cmd", ...args]]
      : ["mvn", args];
  const res = spawnSync(cmd, spawnArgs, {
    cwd: workDir,
    env,
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
  const raw = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  const output = stripAnsi(raw).replace(/\r\n/g, "\n");
  const tests = readSurefireReports(workDir);
  return {
    exitCode: res.status ?? -1,
    summary: parseSummary(output),
    output,
    keyLines: pickKeyLines(output, (res.status ?? 1) === 0 ? "green" : "red"),
    ...(tests.length ? { tests } : {}),
  };
}

const LIST_NODE_JAVA = `public class ListNode {
    int val;
    ListNode next;
    ListNode() {}
    ListNode(int val) { this.val = val; }
    ListNode(int val, ListNode next) { this.val = val; this.next = next; }
}
`;

const TREE_NODE_JAVA = `public class TreeNode {
    int val;
    TreeNode left;
    TreeNode right;
    TreeNode() {}
    TreeNode(int val) { this.val = val; }
    TreeNode(int val, TreeNode left, TreeNode right) { this.val = val; this.left = left; this.right = right; }
}
`;

async function writeSources(workDir: string, solutionCode: string, testCode: string, testClass: string) {
  const mainDir = path.join(workDir, "src", "main", "java");
  await mkdir(mainDir, { recursive: true });
  await mkdir(path.join(workDir, "src", "test", "java"), { recursive: true });
  await writeFile(path.join(mainDir, "Solution.java"), solutionCode, "utf8");
  // Helper node classes available to both Solution and JUnit tests (linked list / binary tree tasks).
  await writeFile(path.join(mainDir, "ListNode.java"), LIST_NODE_JAVA, "utf8");
  await writeFile(path.join(mainDir, "TreeNode.java"), TREE_NODE_JAVA, "utf8");
  await writeFile(path.join(workDir, "src", "test", "java", `${testClass}.java`), testCode, "utf8");
}

/** Rules-based RED check: every executed test must fail on the stub, none may pass or be skipped. */
export function redPhaseProblems(red: PhaseResult): string[] {
  const problems: string[] = [];
  if (red.exitCode === 0) problems.push("RED phase unexpectedly passed: tests do not fail against the stub");
  if (!red.summary || red.summary.run === 0) {
    problems.push("RED phase: no tests were executed");
    return problems;
  }
  const s = red.summary;
  if (s.skipped > 0) problems.push(`RED phase: ${s.skipped} test(s) skipped on the stub`);
  const failed = s.failures + s.errors;
  if (failed !== s.run) {
    problems.push(`RED phase: only ${failed} of ${s.run} tests failed on the stub — no test may pass on the stub`);
  }
  return problems;
}

export async function validateJava(opts: {
  slug: string;
  contentDir: string;
  runnerDir: string;
  testClass?: string;
  /** Progress-event stage/phase names (generate runs validation inside its own stage). */
  progressStage?: string;
  progressPrefix?: string;
}): Promise<ValidationResult> {
  const { slug, contentDir, runnerDir } = opts;
  const progressStage = opts.progressStage ?? "validate";
  const progressPrefix = opts.progressPrefix ?? "";
  const testClass = opts.testClass ?? "SolutionTest";
  const paths = slugPaths(slug, { contentBase: contentDir, runnerBase: runnerDir });
  const dir = paths.contentRoot;
  const problem = JSON.parse(await readFile(paths.problemPath, "utf8")) as ProblemJson;
  const testCode = await readFile(path.join(dir, `${testClass}.java`), "utf8");
  const solutionCode = await readFile(paths.solutionPath, "utf8");
  const jdkHome = findJdk();

  const runPhase = async (workDir: string, solution: string): Promise<PhaseResult> => {
    // Start from a clean directory: stale sources/classes from a previous run (or another testClass)
    // would otherwise be compiled by Maven and produce non-reproducible failures.
    await rm(workDir, { recursive: true, force: true });
    await mkdir(workDir, { recursive: true });
    await cp(path.join(runnerDir, "pom.xml"), path.join(workDir, "pom.xml"));
    await writeSources(workDir, solution, testCode, testClass);
    return runMaven(workDir, jdkHome, testClass);
  };

  // RED: tests against the LeetCode stub; GREEN: against the real solution. Separate directories per phase.
  const stub = javaStubFromSnippet(problem.javaCode);
  emitProgress(slug, progressStage, { phase: `${progressPrefix}red`, detail: "Maven RED (stub)" });
  const red = await runPhase(paths.runnerRedDir, stub);
  emitProgress(slug, progressStage, {
    phase: `${progressPrefix}red`,
    done: 1,
    total: 1,
    detail: red.summary ? `${red.summary.run} test(s), ${red.summary.failures + red.summary.errors} failed` : "no summary",
  });
  emitProgress(slug, progressStage, { phase: `${progressPrefix}green`, detail: "Maven GREEN (solution)" });
  const green = await runPhase(paths.runnerGreenDir, solutionCode);
  emitProgress(slug, progressStage, {
    phase: `${progressPrefix}green`,
    done: 1,
    total: 1,
    detail: green.summary ? `${green.summary.run} test(s), ${green.summary.failures + green.summary.errors} failed` : "no summary",
  });

  const problems: string[] = [...redPhaseProblems(red)];
  if (green.exitCode !== 0) problems.push(`GREEN phase failed: mvn exit code ${green.exitCode}`);
  if (!green.summary) problems.push("GREEN phase: could not parse test summary");
  else {
    if (green.summary.failures > 0 || green.summary.errors > 0)
      problems.push(`GREEN phase: ${green.summary.failures} failures, ${green.summary.errors} errors`);
    if (green.summary.skipped > 0) problems.push(`GREEN phase: ${green.summary.skipped} test(s) skipped`);
    if (green.summary.run < 2) problems.push("GREEN phase: expected at least 2 tests");
  }

  const home = os.homedir();
  const result: ValidationResult = {
    slug,
    jdkHome: jdkHome.startsWith(home) ? `~${jdkHome.slice(home.length)}` : jdkHome,
    ranAt: new Date().toISOString(),
    testClass,
    red,
    green,
    ok: problems.length === 0,
    problems,
    inputsHash: computeValidationInputsHash(solutionCode, testCode, problem.javaCode ?? ""),
  };
  await writeFileAtomic(paths.validationPath, `${JSON.stringify(result, null, 2)}\n`);
  emitProgress(slug, progressStage, {
    phase: `${progressPrefix}${problems.length ? "failed" : "done"}`,
    done: 1,
    total: 1,
    detail: problems.length ? problems[0] : "validation OK",
  });
  return result;
}
