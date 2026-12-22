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
        scene.examples.forEach((e, i) => ref(e.atSegment, `example[${i}]`));
        break;
      case "concept":
        scene.cards.forEach((c, i) => ref(c.atSegment, `card[${i}]`));
        break;
      case "diagram":
        scene.states.forEach((st, i) => ref(st.atSegment, `state[${i}]`));
        scene.code?.activeLines.forEach((a, i) => ref(a.atSegment, `activeLines[${i}]`));
        break;
      case "flow":
        scene.stages.forEach((st, i) => ref(st.atSegment, `stage[${i}]`));
        break;
      case "compare":
        scene.left.items.forEach((it, i) => ref(it.atSegment, `left.item[${i}]`));
        scene.right.items.forEach((it, i) => ref(it.atSegment, `right.item[${i}]`));
        ref(scene.takeawayAtSegment, "takeaway");
        break;
      case "tests": {
        scene.bullets.forEach((b, i) => ref(b.atSegment, `bullet[${i}]`));
        const testCount = (scene.code.match(/@Test\b/g) ?? []).length;
        if (testCount === 0) problems.push(`${sid}: tests scene code has no @Test methods`);
        if (scene.bullets.length !== testCount)
          problems.push(`${sid}: tests bullets (${scene.bullets.length}) != @Test methods (${testCount}) — one bullet per test`);
        break;
      }
      case "terminal":
        scene.lines.forEach((l, i) => ref(l.atSegment, `line[${i}]`));
        ref(scene.badge?.atSegment, "badge");
        break;
      case "solution": {
        scene.plan.forEach((p, i) => ref(p.atSegment, `plan[${i}]`));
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
  if (problems.length) throw new Error("script.json is inconsistent:\n - " + problems.join("\n - "));
}

export async function loadScript(contentDir: string, slug: string): Promise<Script> {
  const raw = JSON.parse(await readFile(path.join(contentDir, slug, "script.json"), "utf8"));
  const parsed = ScriptSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n - ");
    throw new Error(`script.json does not match schema:\n - ${issues}`);
  }
  assertScript(parsed.data);
  return parsed.data;
}
