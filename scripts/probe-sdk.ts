import { OpenCode } from "@opencode/sdk";

const modelArg = process.argv[2];
const opencode = await OpenCode.create({
  log: { level: "error", emit: (e: any) => console.error("[sdk]", e?.message ?? e) },
});
try {
  let model: { providerID: string; id: string } | undefined;
  if (modelArg) {
    const [providerID, ...rest] = modelArg.split("/");
    model = { providerID, id: rest.join("/") };
  }
  const session = await opencode.sessions.create({
    title: "probe",
    location: { directory: process.cwd() },
    ...(model ? { model } : {}),
  });
  console.log("session ok:", session.id, "model:", model ?? "(default)");
  const t0 = Date.now();
  const res = await opencode.sessions.generate({
    sessionID: session.id,
    prompt: "Ответь ровно одним словом: ок",
  });
  console.log("elapsed ms:", Date.now() - t0);
  console.log("text:", JSON.stringify(res.text));
  console.log("tokens:", JSON.stringify(res.tokens));
} catch (e: any) {
  console.error("PROBE ERROR:", e?.stack ?? e);
  process.exitCode = 1;
} finally {
  await opencode.close();
}
