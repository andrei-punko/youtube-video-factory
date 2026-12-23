import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import type { ProblemJson } from "../schemas.js";

const GRAPHQL = "https://leetcode.com/graphql";

const QUERY = `query questionData($titleSlug: String!) {
  question(titleSlug: $titleSlug) {
    questionId
    title
    titleSlug
    difficulty
    content
    exampleTestcases
    sampleTestCase
    metaData
    hints
    codeSnippets { lang langSlug code }
    topicTags { name slug }
  }
}`;

function decodeEntities(s: string): string {
  return s
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&hellip;/g, "…")
    .replace(/&minus;/g, "−")
    .replace(/&le;/g, "≤")
    .replace(/&ge;/g, "≥")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)));
}

/** Lightweight HTML -> readable Markdown-ish text for LeetCode statements. */
export function htmlToText(html: string): string {
  let s = html.replace(/\r\n/g, "\n");
  s = s.replace(/<pre[^>]*>/gi, "\n```\n").replace(/<\/pre>/gi, "\n```\n");
  s = s.replace(/<(strong|b)>/gi, "**").replace(/<\/(strong|b)>/gi, "**");
  s = s.replace(/<(em|i)>/gi, "*").replace(/<\/(em|i)>/gi, "*");
  s = s.replace(/<sup[^>]*>/gi, "^").replace(/<\/sup>/gi, "");
  s = s.replace(/<code[^>]*>/gi, "`").replace(/<\/code>/gi, "`");
  s = s.replace(/<li[^>]*>/gi, "\n- ").replace(/<\/li>/gi, "");
  s = s.replace(/<br\s*\/?>/gi, "\n");
  s = s.replace(/<\/p>/gi, "\n\n").replace(/<p[^>]*>/gi, "");
  s = s.replace(/<\/(ul|ol|div)>/gi, "\n");
  s = s.replace(/<[^>]+>/g, "");
  s = decodeEntities(s);
  s = s
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").replace(/^ +| +$/g, ""))
    .join("\n");
  s = s
    .replace(/```\s*\n\s*```/g, "```")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/^\s+|\s+$/g, "");
  return s;
}

type GraphQLResponse = {
  data?: {
    question?: {
      questionId: string;
      title: string;
      titleSlug: string;
      difficulty: "Easy" | "Medium" | "Hard";
      content: string;
      exampleTestcases: string;
      sampleTestCase: string;
      metaData: string;
      hints: string[];
      codeSnippets: { lang: string; langSlug: string; code: string }[];
      topicTags: { name: string; slug: string }[];
    } | null;
  };
  errors?: { message: string }[];
};

export async function fetchProblem(slug: string): Promise<ProblemJson> {
  const res = await fetch(GRAPHQL, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      referer: `https://leetcode.com/problems/${slug}/`,
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) youtube-video-factory/0.1",
      origin: "https://leetcode.com",
    },
    body: JSON.stringify({ query: QUERY, variables: { titleSlug: slug } }),
  });
  if (!res.ok) throw new Error(`LeetCode GraphQL HTTP ${res.status}: ${res.statusText}`);
  const json = (await res.json()) as GraphQLResponse;
  if (json.errors?.length) throw new Error(`LeetCode GraphQL error: ${json.errors.map((e) => e.message).join("; ")}`);
  const q = json.data?.question;
  if (!q) throw new Error(`Problem "${slug}" not found`);
  const javaSnippet = q.codeSnippets.find((s) => s.langSlug === "java");
  if (!javaSnippet) throw new Error(`Problem "${slug}" has no Java snippet`);
  let metaData: ProblemJson["metaData"] = { params: [] };
  try {
    metaData = JSON.parse(q.metaData);
  } catch {
    // keep empty params
  }
  return {
    slug,
    questionId: q.questionId,
    title: q.title,
    titleSlug: q.titleSlug,
    difficulty: q.difficulty,
    contentHtml: q.content,
    contentText: htmlToText(q.content),
    exampleTestcases: q.exampleTestcases,
    sampleTestCase: q.sampleTestCase,
    metaData,
    codeSnippets: q.codeSnippets,
    javaCode: javaSnippet.code,
    topicTags: q.topicTags,
    hints: q.hints ?? [],
    fetchedAt: new Date().toISOString(),
  };
}

export function renderStatementMarkdown(p: ProblemJson): string {
  const tags = p.topicTags.map((t) => t.name).join(", ");
  return [
    `# ${p.questionId}. ${p.title}`,
    "",
    `**Difficulty:** ${p.difficulty}  `,
    `**Tags:** ${tags}  `,
    `**LeetCode:** https://leetcode.com/problems/${p.slug}/`,
    "",
    p.contentText,
    "",
    "## Java signature",
    "",
    "```java",
    p.javaCode,
    "```",
    "",
    "## Examples (raw testcases)",
    "",
    "```",
    p.exampleTestcases,
    "```",
    "",
  ].join("\n");
}

export async function saveProblem(slug: string, contentDir: string): Promise<ProblemJson> {
  const problem = await fetchProblem(slug);
  const dir = path.join(contentDir, slug);
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, "problem.json"), `${JSON.stringify(problem, null, 2)}\n`, "utf8");
  await writeFile(path.join(dir, "statement.md"), renderStatementMarkdown(problem), "utf8");
  return problem;
}

/** Derive a Java stub from the LeetCode snippet: same signature, empty body. */
export function javaStubFromSnippet(javaCode: string): string {
  // Keep the signature, throw from the body so the RED phase fails loudly.
  const lines = javaCode.replace(/\r\n/g, "\n").split("\n");
  const signatureIdx = lines.findIndex((l) => /^\s*public\s+.+\(.*\)\s*\{\s*$/.test(l));
  if (signatureIdx === -1) return javaCode;
  const sig = lines[signatureIdx]!;
  
  return [
    "class Solution {",
    `    ${sig.trim()}`,
    '        throw new UnsupportedOperationException("not implemented yet");',
    "    }",
    "}",
    "",
  ].join("\n");
}
