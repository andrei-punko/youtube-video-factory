import { OpenCode } from "@opencode/sdk";

const DEFAULT_MODEL = "opencode-go/deepseek-v4.1-flash";
const DEFAULT_PROMPT = "Ответь ровно одним словом: ок";

const modelArg = process.argv[2] ?? process.env.OPENCODE_MODEL ?? DEFAULT_MODEL;
const prompt = process.argv.slice(3).join(" ") || DEFAULT_PROMPT;

const opencode = await OpenCode.create({
  log: { level: "error", emit: (e: any) => console.error("[sdk]", e?.message ?? e) },
});
try {
  const [providerID = "", ...rest] = modelArg.split("/");
  const model = { providerID, id: rest.join("/") };
  const session = await opencode.sessions.create({
    title: "probe",
    location: { directory: process.cwd() },
    model,
  });
  console.log("session ok:", session.id, "model:", model);
  const t0 = Date.now();
  const res = await opencode.sessions.generate({
    sessionID: session.id,
    prompt,
  });
  console.log("elapsed ms:", Date.now() - t0);
  console.log("text:", JSON.stringify(res.text));
  console.log("tokens:", JSON.stringify(res.tokens));
  console.log("cost:", JSON.stringify(res.cost));
} catch (e: any) {
  console.error("PROBE ERROR:", e?.stack ?? e);
  process.exitCode = 1;
} finally {
  await opencode.close();
}
