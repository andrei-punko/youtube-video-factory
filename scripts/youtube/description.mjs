// @ts-check
// Human-readable description.md helpers (pure; no API calls and no CLI side effects).

// Channel convention: the configured support block (channel.config.json) goes before the chapters
// (or before the hashtags when there are no chapters). Added only if missing; empty config = no block.
export function ensureSupport(description, channel = { supportBlock: [], supportMarker: "" }) {
  const block = Array.isArray(channel.supportBlock) ? channel.supportBlock.filter(Boolean) : [];
  if (!block.length) return description;
  const marker = channel.supportMarker || block[0];
  if (marker && description.includes(marker)) return description;
  const lines = description.split("\n");
  let idx = lines.findIndex((l) => /^\d{1,2}:\d{2}(?::\d{2})?\s/.test(l));
  if (idx < 0) {
    const hashtags = lines.findIndex((l) => /^#[^\s#]+\s+#/.test(l));
    idx = hashtags >= 0 ? hashtags : -1;
  }
  if (idx >= 0) {
    lines.splice(idx, 0, ...block, "");
    return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  return `${description}\n\n${block.join("\n")}`;
}

// Legacy fallback: description.md -> YouTube title + description: "# Title" is the title,
// "## Файлы" (local repo paths) is dropped, "## Главы" / "## Хештеги" headings are dropped.
// New outputs carry structured out/<slug>/metadata.json and skip this markdown parsing.
export function parseDescription(md, channel = { supportBlock: [], supportMarker: "" }) {
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  let title = "";
  const out = [];
  let skip = false;
  for (const line of lines) {
    if (!title && line.startsWith("# ")) {
      title = line.slice(2).trim();
      continue;
    }
    const h2 = /^##\s+(.*)$/.exec(line);
    if (h2) {
      skip = /^Файлы$/i.test(h2[1].trim());
      if (skip || /^(Главы|Хештеги)$/i.test(h2[1].trim())) continue;
    }
    if (skip) continue;
    out.push(line);
  }
  const description = ensureSupport(out.join("\n").replace(/\n{3,}/g, "\n\n").trim(), channel);
  const hashtagLine = out.map((l) => l.trim()).find((l) => /^#[^\s#]+(?:\s+#[^\s#]+)+$/.test(l));
  const hashtags = hashtagLine ? hashtagLine.split(/\s+/).map((h) => h.slice(1)) : [];
  return { title, description, hashtags };
}
