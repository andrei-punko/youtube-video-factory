import { readFile } from "node:fs/promises";
import path from "node:path";
import { ScriptSchema, type Script } from "../schemas.js";

export function checkScript(script: Script): string[] {
  const problems: string[] = [];
  const sceneIds = new Set<string>();
  const segmentIds = new Set<string>();
  const sceneSegmentIds = new Map<string, Set<string>>();

  script.scenes.forEach((scene, si) => {
    const sid = scene.id ?? `scene-${si + 1}`;
    if (sceneIds.has(sid)) problems.push(`duplicate scene id "${sid}"`);
    sceneIds.add(sid);
    const local = new Set<string>();
    for (const seg of scene.segments) {
      if (segmentIds.has(seg.id)) problems.push(`duplicate segment id "${seg.id}"`);
      segmentIds.add(seg.id);
      local.add(seg.id);
    }
    sceneSegmentIds.set(sid, local);
  });

  script.scenes.forEach((scene, si) => {
    const sid = scene.id ?? `scene-${si + 1}`;
    const local = sceneSegmentIds.get(sid)!;
    const ref = (r: string | undefined, where: string) => {
      if (r && !local.has(r)) problems.push(`${sid}: ${where} references unknown segment "${r}"`);
    };
    switch (scene.type) {
      case "statement":
        scene.examples.forEach((e, i) => { ref(e.atSegment, `example[${i}]`); });
        break;
      case "concept":
        scene.cards.forEach((c, i) => { ref(c.atSegment, `card[${i}]`); });
        break;
      case "diagram": {
        scene.states.forEach((st, i) => { ref(st.atSegment, `state[${i}]`); });
        scene.code?.activeLines.forEach((a, i) => { ref(a.atSegment, `activeLines[${i}]`); });
        const segOrder = new Map(scene.segments.map((seg, idx) => [seg.id, idx]));
        const seenStates = new Set<string>();
        let prevIdx = -1;
        scene.states.forEach((st, i) => {
          if (seenStates.has(st.atSegment)) problems.push(`${sid}: state[${i}] reuses atSegment "${st.atSegment}" — one state per segment`);
          seenStates.add(st.atSegment);
          const idx = segOrder.get(st.atSegment);
          if (idx !== undefined) {
            if (idx < prevIdx) problems.push(`${sid}: state[${i}] atSegment "${st.atSegment}" goes back in segment order`);
            prevIdx = Math.max(prevIdx, idx);
          }
        });
        break;
      }
      case "flow":
        scene.stages.forEach((st, i) => { ref(st.atSegment, `stage[${i}]`); });
        break;
      case "compare":
        scene.left.items.forEach((it, i) => { ref(it.atSegment, `left.item[${i}]`); });
        scene.right.items.forEach((it, i) => { ref(it.atSegment, `right.item[${i}]`); });
        ref(scene.takeawayAtSegment, "takeaway");
        break;
      case "tests": {
        scene.bullets.forEach((b, i) => { ref(b.atSegment, `bullet[${i}]`); });
        const testCount = (scene.code.match(/@Test\b/g) ?? []).length;
        if (testCount === 0) problems.push(`${sid}: tests scene code has no @Test methods`);
        if (scene.bullets.length !== testCount)
          problems.push(`${sid}: tests bullets (${scene.bullets.length}) != @Test methods (${testCount}) — one bullet per test`);
        break;
      }
      case "terminal":
        scene.lines.forEach((l, i) => { ref(l.atSegment, `line[${i}]`); });
        ref(scene.badge?.atSegment, "badge");
        break;
      case "solution": {
        scene.plan.forEach((p, i) => { ref(p.atSegment, `plan[${i}]`); });
        const lines = scene.code.replace(/\n$/, "").split("\n");
        let expected = 1;
        scene.blocks.forEach((b, i) => {
          ref(b.atSegment, `block[${i}]`);
          if (b.fromLine !== expected) problems.push(`${sid}: block[${i}] starts at line ${b.fromLine}, expected ${expected}`);
          if (b.toLine < b.fromLine) problems.push(`${sid}: block[${i}] has toLine < fromLine`);
          if (b.toLine > lines.length) problems.push(`${sid}: block[${i}] ends at line ${b.toLine}, code has ${lines.length} lines`);
          expected = b.toLine + 1;
        });
        if (expected !== lines.length + 1) problems.push(`${sid}: blocks cover up to line ${expected - 1}, code has ${lines.length} lines`);
        if (scene.plan.length !== scene.blocks.length) {
          problems.push(`${sid}: plan has ${scene.plan.length} items, blocks has ${scene.blocks.length} — one plan item per block`);
        }
        const seenBlockSegments = new Set<string>();
        scene.blocks.forEach((b, i) => {
          if (seenBlockSegments.has(b.atSegment)) problems.push(`${sid}: block[${i}] reuses atSegment "${b.atSegment}"`);
          seenBlockSegments.add(b.atSegment);
          const p = scene.plan[i];
          if (p && p.atSegment !== b.atSegment) {
            problems.push(`${sid}: block[${i}] atSegment "${b.atSegment}" does not match plan[${i}] atSegment "${p.atSegment}"`);
          }
        });
        break;
      }
      default:
        break;
    }
  });
  return problems;
}

export function assertScript(script: Script): void {
  const problems = checkScript(script);
  if (problems.length) throw new Error(`script.json is inconsistent:\n - ${problems.join("\n - ")}`);
}

export function normalizeSourceCode(text: string): string {
  return text.replace(/\r\n/g, "\n").replace(/\n$/, "");
}

/**
 * Ensure the code shown on screen (solution, tests, walkthrough) is the same code that
 * `validate` compiles and runs from Solution.java / SolutionTest.java.
 */
export function checkSceneCodeAgainstSources(
  script: Pick<Script, "scenes">,
  sources: { solution: string | null; tests: string | null },
): string[] {
  const problems: string[] = [];
  const check = (file: string, scenes: { sid: string; code: string }[], actual: string | null) => {
    if (!scenes.length) return;
    if (actual === null) {
      problems.push(`missing ${file} required by scene(s) ${scenes.map((s) => s.sid).join(", ")}`);
      return;
    }
    const expected = normalizeSourceCode(actual);
    for (const s of scenes) {
      if (normalizeSourceCode(s.code) !== expected) problems.push(`${s.sid}: code does not match ${file}`);
    }
  };
  const solutionScenes: { sid: string; code: string }[] = [];
  const testScenes: { sid: string; code: string }[] = [];
  script.scenes.forEach((scene, si) => {
    const sid = scene.id ?? `scene-${si + 1}`;
    if (scene.type === "solution") solutionScenes.push({ sid, code: scene.code });
    if (scene.type === "diagram" && scene.code) solutionScenes.push({ sid, code: scene.code.code });
    if (scene.type === "tests") testScenes.push({ sid, code: scene.code });
  });
  check("Solution.java", solutionScenes, sources.solution);
  check("SolutionTest.java", testScenes, sources.tests);
  return problems;
}

export async function loadScript(contentDir: string, slug: string): Promise<Script> {
  const raw = JSON.parse(await readFile(path.join(contentDir, slug, "script.json"), "utf8"));
  const parsed = ScriptSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n - ");
    throw new Error(`script.json does not match schema:\n - ${issues}`);
  }
  const script = parsed.data;
  const problems = checkScript(script);
  if (script.slug !== slug) {
    problems.push(`script.slug "${script.slug}" does not match directory "${slug}"`);
  }
  const readSource = async (file: string): Promise<string | null> => {
    try {
      return await readFile(path.join(contentDir, slug, file), "utf8");
    } catch {
      return null;
    }
  };
  problems.push(
    ...checkSceneCodeAgainstSources(script, {
      solution: await readSource("Solution.java"),
      tests: await readSource("SolutionTest.java"),
    }),
  );
  if (problems.length) {
    throw new Error(`script.json is inconsistent:\n - ${problems.join("\n - ")}`);
  }
  return script;
}
