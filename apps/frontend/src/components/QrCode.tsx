import QRCode from 'qrcode';
import { useMemo } from 'react';

/** Un quadrato 1×1 per ogni modulo scuro, in un solo percorso (nessuna immagine `data:`, nessuno stile in linea). */
function darkModulesPath(text: string): { size: number; path: string } {
  const { modules } = QRCode.create(text, { errorCorrectionLevel: 'M' });
  let path = '';
  for (let row = 0; row < modules.size; row += 1) {
    for (let col = 0; col < modules.size; col += 1) {
      if (modules.get(row, col)) path += `M${col} ${row}h1v1h-1z`;
    }
  }
  return { size: modules.size, path };
}

/** QR code come SVG disegnato con elementi React, con il bordo bianco di un modulo richiesto dai lettori. */
export function QrCode({ text, label, className }: { text: string; label: string; className?: string }) {
  const { size, path } = useMemo(() => darkModulesPath(text), [text]);
  return (
    <svg role="img" aria-label={label} viewBox={`-1 -1 ${size + 2} ${size + 2}`} shapeRendering="crispEdges" className={className}>
      <rect x={-1} y={-1} width={size + 2} height={size + 2} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}
