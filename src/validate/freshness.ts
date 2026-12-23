import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";

/** Content hash of the inputs that a validation run depends on. */
export function computeValidationInputsHash(solutionCode: string, testCode: string, problemJavaCode: string): string {
  const material = [solutionCode, testCode, problemJavaCode].join("\0");
  return createHash("sha256").update(material, "utf8").digest("hex");
}

export type ValidationPaths = {
  validationPath: string;
  solutionPath: string;
  testPath: string;
  problemPath: string;
};

/**
 * True when validation.json exists and matches the current Solution.java / SolutionTest.java /
 * problem.json. Files written before `inputsHash` was stored fall back to mtime comparison.
 */
export function isValidationFresh(paths: ValidationPaths): boolean {
  if (!existsSync(paths.validationPath)) return false;
  let parsed: { inputsHash?: unknown } | null = null;
  try {
    parsed = JSON.parse(readFileSync(paths.validationPath, "utf8")) as { inputsHash?: unknown };
  } catch {
    return false;
  }
  if (parsed && typeof parsed.inputsHash === "string") {
    try {
      if (!existsSync(paths.solutionPath) || !existsSync(paths.testPath) || !existsSync(paths.problemPath)) return false;
      const problem = JSON.parse(readFileSync(paths.problemPath, "utf8")) as { javaCode?: string };
      const hash = computeValidationInputsHash(
        readFileSync(paths.solutionPath, "utf8"),
        readFileSync(paths.testPath, "utf8"),
        problem.javaCode ?? "",
      );
      return hash === parsed.inputsHash;
    } catch {
      return false;
    }
  }
  try {
    const validated = statSync(paths.validationPath).mtimeMs;
    for (const f of [paths.solutionPath, paths.testPath, paths.problemPath]) {
      if (existsSync(f) && statSync(f).mtimeMs > validated) return false;
    }
    return true;
  } catch {
    return false;
  }
}
