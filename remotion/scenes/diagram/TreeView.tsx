import type React from "react";
import { COLORS, FONT_MONO, accent } from "../../theme";
import type { DiagramStateT } from "../../types";
import { FocusRed } from "./shared";

export const TreeView: React.FC<{ tree: NonNullable<DiagramStateT["tree"]>; width: number; focusIndices?: number[] }> = ({ tree, width, focusIndices }) => {
  type TNode = { idx: number; val: number | string; x: number; depth: number };
  const nodes: TNode[] = [];
  let counter = 0;
  let maxDepth = 0;
  const build = (i: number, depth: number) => {
    if (i >= tree.values.length || tree.values[i] === null) return;
    const li = 2 * i + 1;
    const ri = 2 * i + 2;
    build(li, depth + 1);
    nodes.push({ idx: i, val: tree.values[i]!, x: counter++, depth });
    maxDepth = Math.max(maxDepth, depth);
    build(ri, depth + 1);
  };
  build(0, 0);
  const byIdx = new Map(nodes.map((n) => [n.idx, n]));
  const svgW = width - 52;
  const slots = Math.max(1, nodes.length);
  const slotW = svgW / slots;
  const r = Math.max(20, Math.min(27, slotW * 0.36));
  const levelH = 82;
  const svgH = (maxDepth + 1) * levelH + 16;
  // Keep circles (including the focused ring) inside the SVG bounds; the old +26px offset
  // pushed the rightmost node past the right edge once its focus ring was drawn.
  const edgePad = r + 8;
  const pos = (n: TNode) => ({
    cx: Math.max(edgePad, Math.min(svgW - edgePad, (n.x + 0.5) * slotW)),
    cy: 36 + n.depth * levelH,
  });
  const edges: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (const n of nodes) {
    for (const ci of [2 * n.idx + 1, 2 * n.idx + 2]) {
      const ch = byIdx.get(ci);
      if (ch) {
        const p = pos(n);
        const q = pos(ch);
        edges.push({ x1: p.cx, y1: p.cy, x2: q.cx, y2: q.cy });
      }
    }
  }
  return (
    <div
      style={{
        width,
        boxSizing: "border-box",
        padding: "20px 26px",
        borderRadius: 22,
        background: "linear-gradient(160deg, rgba(15,23,42,0.9), rgba(9,14,28,0.92))",
        border: "1px solid rgba(148,163,184,0.2)",
        boxShadow: "0 18px 50px rgba(0,0,0,0.32)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <div style={{ fontFamily: FONT_MONO, fontSize: 23, fontWeight: 700, color: COLORS.textSoft }}>{tree.title ?? "tree"}</div>
        <div style={{ fontSize: 16, letterSpacing: 1.8, textTransform: "uppercase", color: COLORS.dim, fontWeight: 700 }}>level-order</div>
      </div>
      <svg width={width - 52} height={svgH} style={{ display: "block", marginTop: 10 }}>
        <title>{tree.title ?? "tree"}</title>
        {edges.map((e, i) => (
          <line key={i} x1={e.x1} y1={e.y1} x2={e.x2} y2={e.y2} stroke="rgba(148,163,184,0.4)" strokeWidth={2.5} />
        ))}
        {nodes.map((n) => {
          const p = pos(n);
          const hl = tree.highlights?.find((h) => h.index === n.idx);
          const c = hl ? accent(hl.accent) : null;
          const focused = focusIndices?.includes(n.idx) ?? false;
          return (
            <g key={n.idx}>
              {focused ? <circle cx={p.cx} cy={p.cy} r={r + 4} fill="none" stroke={FocusRed} strokeWidth={3} /> : null}
              <circle
                cx={p.cx}
                cy={p.cy}
                r={r}
                fill={c ? c.soft.replace(/0\.\d+\)/, "0.35)") : "rgba(30,41,59,0.85)"}
                stroke={c ? c.main : "rgba(148,163,184,0.4)"}
                strokeWidth={2.5}
              />
              <text
                x={p.cx}
                y={p.cy + 1}
                textAnchor="middle"
                dominantBaseline="middle"
                fill={c ? c.text : COLORS.text}
                style={{ fontFamily: FONT_MONO, fontSize: Math.round(r * 0.9), fontWeight: 700 }}
              >
                {String(n.val)}
              </text>
              <text x={p.cx} y={p.cy + r + 15} textAnchor="middle" fill={COLORS.dim} style={{ fontFamily: FONT_MONO, fontSize: 13 }}>
                {n.idx}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
