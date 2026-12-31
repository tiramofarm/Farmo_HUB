import { useEffect, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Eraser, PenTool, Stamp } from 'lucide-react';
import { SPRING_TACTILE } from '../utils/motion';

interface DigitalSignaturePadProps {
  value: string;
  onChange: (svgPath: string) => void;
  label?: string;
  helperText?: string;
  disabled?: boolean;
  height?: number;
}

const VIEWBOX_W = 420;
const VIEWBOX_H = 140;
const MAX_PATH_CHARS = 7600;

/**
 * Lightweight HTML5 <canvas> signature pad storing ONLY a compact SVG <path d="M ... L ...">
 * string (< 8KB) so it stays 100% free on Firebase Spark (zero base64, zero Firebase Storage).
 */
export function DigitalSignaturePad({
  value,
  onChange,
  label = 'Tanda Tangan Digital',
  helperText = 'Goreskan tanda tangan di kotak berikut (tersimpan sebagai vektor SVG ringan < 8KB).',
  disabled = false,
  height = 140,
}: DigitalSignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const strokesRef = useRef<Array<Array<[number, number]>>>([]);
  const [strokeCount, setStrokeCount] = useState(0);

  const buildSvgPath = (strokes: Array<Array<[number, number]>>): string => {
    const parts: string[] = [];
    for (const pts of strokes) {
      if (pts.length === 0) continue;
      if (pts.length === 1) {
        const [x, y] = pts[0];
        parts.push(`M${x},${y}L${x + 1},${y + 1}`);
        continue;
      }
      const cmds = pts.map(([x, y], idx) => `${idx === 0 ? 'M' : 'L'}${x},${y}`).join('');
      parts.push(cmds);
    }
    const joined = parts.join(' ');
    return joined.length <= MAX_PATH_CHARS ? joined : joined.slice(0, MAX_PATH_CHARS);
  };

  const redrawCanvas = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, VIEWBOX_W, VIEWBOX_H);
    ctx.strokeStyle = '#0B3D2C';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (strokesRef.current.length > 0) {
      for (const pts of strokesRef.current) {
        if (pts.length === 0) continue;
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let i = 1; i < pts.length; i++) {
          ctx.lineTo(pts[i][0], pts[i][1]);
        }
        ctx.stroke();
      }
    } else if (value && value.trim()) {
      try {
        const p2d = new Path2D(value);
        ctx.stroke(p2d);
      } catch {
        // Fallback silently if malformed path
      }
    }
  };

  useEffect(() => {
    if (!value) {
      strokesRef.current = [];
      setStrokeCount(0);
    }
    redrawCanvas();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const getPoint = (e: React.PointerEvent<HTMLCanvasElement>): [number, number] => {
    const canvas = canvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * VIEWBOX_W);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * VIEWBOX_H);
    return [Math.max(0, Math.min(VIEWBOX_W, x)), Math.max(0, Math.min(VIEWBOX_H, y))];
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (disabled) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const pt = getPoint(e);
    strokesRef.current = [...strokesRef.current, [pt]];
    redrawCanvas();
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current || disabled) return;
    const pt = getPoint(e);
    const currentStroke = strokesRef.current[strokesRef.current.length - 1];
    if (!currentStroke) return;
    const prev = currentStroke[currentStroke.length - 1];
    // Downsample points closer than 3px to keep SVG path ultra-lightweight
    if (prev && Math.hypot(pt[0] - prev[0], pt[1] - prev[1]) < 3) return;
    currentStroke.push(pt);
    redrawCanvas();
  };

  const finishStroke = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    setStrokeCount(strokesRef.current.length);
    onChange(buildSvgPath(strokesRef.current));
  };

  const handleClear = () => {
    strokesRef.current = [];
    setStrokeCount(0);
    onChange('');
    redrawCanvas();
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-xs font-semibold text-[#3C5043] dark:text-[#B8CEC0] inline-flex items-center gap-1.5">
          <PenTool className="w-3.5 h-3.5 text-[#0B5D2A]" />
          {label}
        </label>
        {!disabled && (value || strokeCount > 0) && (
          <motion.button
            type="button"
            whileTap={{ scale: 0.96 }}
            transition={SPRING_TACTILE}
            onClick={handleClear}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:border-rose-800/60"
          >
            <Eraser className="w-3 h-3" />
            Hapus Tanda Tangan
          </motion.button>
        )}
      </div>

      <div
        className={`relative rounded-xl border-2 border-dashed overflow-hidden bg-white ${
          disabled
            ? 'border-[#E2E8E5] opacity-80'
            : 'border-[#B9CBC0] hover:border-[#0B5D2A] cursor-crosshair'
        }`}
      >
        <canvas
          ref={canvasRef}
          width={VIEWBOX_W}
          height={VIEWBOX_H}
          style={{ width: '100%', height: `${height}px`, touchAction: 'none' }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
          className="block"
        />
        {!value && strokeCount === 0 && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-[#94A89B] text-xs gap-1">
            <Stamp className="w-4 h-4 opacity-70" />
            <span>Tanda tangan di sini (opsional · tanpa tanda tangan = Stempel Elektronik)</span>
          </div>
        )}
      </div>

      {helperText && (
        <p className="text-[10.5px] text-[#627569] dark:text-[#96B09F]">{helperText}</p>
      )}
    </div>
  );
}

/**
 * Pure SVG renderer for stored Profit Sharing signature paths (works in DOM, Print, and html2canvas PNG).
 */
export function SignatureSvgPreview({
  path,
  className = 'w-44 h-16',
}: {
  path?: string;
  className?: string;
}) {
  if (!path || !path.trim()) return null;
  return (
    <svg
      viewBox={`0 0 ${VIEWBOX_W} ${VIEWBOX_H}`}
      className={className}
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d={path}
        stroke="#0B3D2C"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
