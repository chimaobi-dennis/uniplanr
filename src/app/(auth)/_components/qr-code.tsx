import qrcode from "qrcode-generator";

/**
 * Server-rendered QR code as inline SVG (no client JS, no external service: the secret never leaves the server).
 * Built from the module matrix as one path, so there is no HTML injection surface.
 */
export function QrCode({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const n = qr.getModuleCount();
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`;
  const quiet = 4;
  return (
    <svg role="img" aria-label={label} viewBox={`${-quiet} ${-quiet} ${n + quiet * 2} ${n + quiet * 2}`} shapeRendering="crispEdges" className="mx-auto size-48 rounded-lg bg-white">
      <path d={d} fill="#000" />
    </svg>
  );
}
