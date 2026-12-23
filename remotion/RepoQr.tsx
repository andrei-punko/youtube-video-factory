import type React from "react";
import { useMemo } from "react";
import qrcode from "qrcode-generator";

type RepoQrProps = {
  url: string;
  size: number;
  style?: React.CSSProperties;
};

/** Vector QR code rendered inline so it is bundled by Remotion and works without public/ staging. */
export const RepoQr: React.FC<RepoQrProps> = ({ url, size, style }) => {
  const { count, dark } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(url);
    qr.make();
    const moduleCount = qr.getModuleCount();
    const cells: { row: number; col: number }[] = [];
    for (let row = 0; row < moduleCount; row++) {
      for (let col = 0; col < moduleCount; col++) {
        if (qr.isDark(row, col)) cells.push({ row, col });
      }
    }
    return { count: moduleCount, dark: cells };
  }, [url]);

  const quiet = 4;
  const viewBox = -quiet;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`${viewBox} ${viewBox} ${count + quiet * 2} ${count + quiet * 2}`}
      shapeRendering="crispEdges"
      role="img"
      aria-label={`QR-код: ${url}`}
      style={{ display: "block", ...style }}
    >
      <rect x={viewBox} y={viewBox} width={count + quiet * 2} height={count + quiet * 2} fill="#FFFFFF" />
      <g fill="#07101F">
        {dark.map(({ row, col }) => (
          <rect key={`${row}-${col}`} x={col} y={row} width={1} height={1} />
        ))}
      </g>
    </svg>
  );
};
