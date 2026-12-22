import React, { useMemo } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { AlertCircle } from 'lucide-react';

/**
 * Standards-compliant ISO/IEC 18004 QR Code Model 2 renderer using qrcode.react.
 * Produces real scannable SVG QR codes with quiet zone margin.
 */
export default function QrCodeSvg({
  value,
  size = 220,
  level = null,
  className = '',
  title = 'ZK-Trust Scannable QR Code',
}) {
  const stringValue = typeof value === 'string' ? value : value ? JSON.stringify(value) : '';

  // Choose error correction automatically for optimal scannability:
  // 'M' (15%) for normal session payloads; 'L' (7%) for larger signed credential payloads.
  const effectiveLevel = useMemo(() => {
    if (level) return level;
    return stringValue.length > 350 ? 'L' : 'M';
  }, [level, stringValue.length]);

  if (!stringValue) {
    return (
      <div
        style={{ width: size, height: size }}
        className={`inline-flex flex-col items-center justify-center p-4 bg-slate-950 border border-slate-800 rounded-xl text-slate-400 text-xs text-center gap-2 ${className}`}
      >
        <AlertCircle className="w-5 h-5 text-slate-500" />
        <span>No QR payload available</span>
      </div>
    );
  }

  return (
    <div className={`inline-block p-3 bg-white rounded-xl shadow-lg ${className}`}>
      <QRCodeSVG
        value={stringValue}
        size={size}
        level={effectiveLevel}
        includeMargin={false}
        marginSize={2}
        bgColor="#ffffff"
        fgColor="#0f172a"
        title={title}
        role="img"
        aria-label={title}
      />
    </div>
  );
}
