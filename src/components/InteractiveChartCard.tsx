import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AreaChart as AreaChartIcon,
  BarChart3,
  Combine,
  Layers,
  LayoutGrid,
  LineChart as LineChartIcon,
} from 'lucide-react';
import { formatCompactIDR, formatIDR, formatNumber } from '../utils/format';
import { EASE_IOS, SPRING_TACTILE } from '../utils/motion';

export type ChartStyle = 'bar' | 'line' | 'area' | 'composed';
export type ChartViewMode = 'combined' | 'split';
export type MetricUnit = 'idr' | 'kg' | 'temp' | 'rh' | 'pct' | 'num';

export interface InteractiveSeriesConfig {
  key: string;
  label: string;
  color: string;
  unit?: MetricUnit;
  yAxisId?: 'left' | 'right';
  composedAs?: 'bar' | 'line' | 'area';
  strokeDasharray?: string;
  domain?: [number | 'auto', number | 'auto'];
}

interface InteractiveChartCardProps {
  storageKey: string;
  title: string;
  subtitle?: string;
  headerMeta?: ReactNode;
  data: Array<Record<string, unknown>>;
  xKey: string;
  series: InteractiveSeriesConfig[];
  defaultStyle?: ChartStyle;
  defaultMode?: ChartViewMode;
  heightClass?: string;
  emptyMessage?: string;
  disableSplit?: boolean;
}

interface StoredChartPref {
  mode: ChartViewMode;
  style: ChartStyle;
}

const STYLE_OPTIONS: Array<{
  key: ChartStyle;
  label: string;
  icon: typeof BarChart3;
}> = [
  { key: 'bar', label: 'Batang', icon: BarChart3 },
  { key: 'line', label: 'Garis', icon: LineChartIcon },
  { key: 'area', label: 'Area', icon: AreaChartIcon },
  { key: 'composed', label: 'Kombinasi', icon: Combine },
];

function formatAxisTick(value: unknown, unit: MetricUnit = 'num'): string {
  const num = Number(value);
  if (Number.isNaN(num)) return String(value ?? '');
  switch (unit) {
    case 'idr':
      return formatCompactIDR(num);
    case 'kg':
      return `${formatNumber(num, 0)} kg`;
    case 'temp':
      return `${formatNumber(num, 0)}°C`;
    case 'rh':
    case 'pct':
      return `${formatNumber(num, 0)}%`;
    default:
      return formatNumber(num, 0);
  }
}

function formatTooltipValue(value: unknown, unit: MetricUnit = 'num'): string {
  const num = Number(value);
  if (Number.isNaN(num)) return String(value ?? '');
  switch (unit) {
    case 'idr':
      return formatIDR(num);
    case 'kg':
      return `${formatNumber(num, 1)} KG`;
    case 'temp':
      return `${formatNumber(num, 1)}°C`;
    case 'rh':
      return `${formatNumber(num, 1)}% RH`;
    case 'pct':
      return `${formatNumber(num, 1)}%`;
    default:
      return formatNumber(num, 1);
  }
}

function readStoredPref(
  storageKey: string,
  defaultMode: ChartViewMode,
  defaultStyle: ChartStyle
): StoredChartPref {
  if (typeof window === 'undefined') {
    return { mode: defaultMode, style: defaultStyle };
  }
  try {
    const raw = window.localStorage.getItem(`famohub_chart_pref_${storageKey}`);
    if (!raw) return { mode: defaultMode, style: defaultStyle };
    const parsed = JSON.parse(raw) as Partial<StoredChartPref>;
    const validMode: ChartViewMode =
      parsed.mode === 'combined' || parsed.mode === 'split' ? parsed.mode : defaultMode;
    const validStyle: ChartStyle =
      parsed.style === 'bar' ||
      parsed.style === 'line' ||
      parsed.style === 'area' ||
      parsed.style === 'composed'
        ? parsed.style
        : defaultStyle;
    return { mode: validMode, style: validStyle };
  } catch {
    return { mode: defaultMode, style: defaultStyle };
  }
}

export function InteractiveChartCard({
  storageKey,
  title,
  subtitle,
  headerMeta,
  data,
  xKey,
  series,
  defaultStyle = 'composed',
  defaultMode = 'combined',
  heightClass = 'h-72',
  emptyMessage = 'Belum ada data pada periode Global Filter ini.',
  disableSplit = false,
}: InteractiveChartCardProps) {
  const uid = useId().replace(/:/g, '');
  const initialPref = useMemo(
    () => readStoredPref(storageKey, defaultMode, defaultStyle),
    [storageKey, defaultMode, defaultStyle]
  );

  const [mode, setMode] = useState<ChartViewMode>(initialPref.mode);
  const [style, setStyle] = useState<ChartStyle>(initialPref.style);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(
        `famohub_chart_pref_${storageKey}`,
        JSON.stringify({ mode, style })
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [storageKey, mode, style]);

  const canSplit = series.length > 1 && !disableSplit;
  const effectiveMode: ChartViewMode = canSplit ? mode : 'combined';

  const leftSeries = series.filter((s) => (s.yAxisId || 'left') === 'left');
  const rightSeries = series.filter((s) => s.yAxisId === 'right');
  const hasDualAxis = leftSeries.length > 0 && rightSeries.length > 0;
  const leftUnit: MetricUnit = leftSeries[0]?.unit || series[0]?.unit || 'num';
  const rightUnit: MetricUnit = rightSeries[0]?.unit || 'num';

  const unitByLabel = useMemo(() => {
    const map = new Map<string, MetricUnit>();
    series.forEach((s) => map.set(s.label, s.unit || 'num'));
    return map;
  }, [series]);

  const renderCombinedChart = () => {
    const commonAxis = (
      <>
        <CartesianGrid strokeDasharray="3 3" stroke="#E2E8E5" />
        <XAxis dataKey={xKey} tick={{ fontSize: 11, fill: '#54675B' }} />
        <YAxis
          yAxisId="left"
          domain={leftSeries[0]?.domain}
          tick={{ fontSize: 11, fill: '#54675B' }}
          tickFormatter={(v) => formatAxisTick(v, leftUnit)}
        />
        {hasDualAxis && (
          <YAxis
            yAxisId="right"
            orientation="right"
            domain={rightSeries[0]?.domain}
            tick={{ fontSize: 11, fill: '#54675B' }}
            tickFormatter={(v) => formatAxisTick(v, rightUnit)}
          />
        )}
        <Tooltip
          contentStyle={{
            borderRadius: 14,
            border: '1px solid #E2E8E5',
            fontSize: 12,
            boxShadow: '0 8px 24px rgba(7,17,11,0.08)',
          }}
          formatter={(val, name) => {
            const label = String(name);
            return [formatTooltipValue(val, unitByLabel.get(label) || 'num'), label];
          }}
        />
        <Legend wrapperStyle={{ fontSize: 12 }} />
      </>
    );

    if (style === 'bar') {
      return (
        <BarChart data={data}>
          {commonAxis}
          {series.map((s) => (
            <Bar
              key={s.key}
              yAxisId={hasDualAxis ? s.yAxisId || 'left' : 'left'}
              dataKey={s.key}
              name={s.label}
              fill={s.color}
              radius={[6, 6, 0, 0]}
              maxBarSize={28}
            />
          ))}
        </BarChart>
      );
    }

    if (style === 'line') {
      return (
        <LineChart data={data}>
          {commonAxis}
          {series.map((s) => (
            <Line
              key={s.key}
              yAxisId={hasDualAxis ? s.yAxisId || 'left' : 'left'}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2.4}
              strokeDasharray={s.strokeDasharray}
              dot={{ r: 3.5, fill: s.color }}
              activeDot={{ r: 5 }}
            />
          ))}
        </LineChart>
      );
    }

    if (style === 'area') {
      return (
        <AreaChart data={data}>
          <defs>
            {series.map((s) => (
              <linearGradient key={s.key} id={`${uid}-grad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="5%" stopColor={s.color} stopOpacity={0.26} />
                <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
              </linearGradient>
            ))}
          </defs>
          {commonAxis}
          {series.map((s) => (
            <Area
              key={s.key}
              yAxisId={hasDualAxis ? s.yAxisId || 'left' : 'left'}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              fill={`url(#${uid}-grad-${s.key})`}
              strokeWidth={2.2}
            />
          ))}
        </AreaChart>
      );
    }

    // Composed (Bar + Line/Area)
    return (
      <ComposedChart data={data}>
        <defs>
          {series.map((s) => (
            <linearGradient key={s.key} id={`${uid}-cgrad-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={s.color} stopOpacity={0.22} />
              <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          ))}
        </defs>
        {commonAxis}
        {series.map((s, idx) => {
          const kind =
            s.composedAs || (idx < Math.max(1, series.length - 1) && series.length > 1 ? 'bar' : 'line');
          const axisId = hasDualAxis ? s.yAxisId || 'left' : 'left';
          if (kind === 'bar') {
            return (
              <Bar
                key={s.key}
                yAxisId={axisId}
                dataKey={s.key}
                name={s.label}
                fill={s.color}
                radius={[6, 6, 0, 0]}
                maxBarSize={26}
              />
            );
          }
          if (kind === 'area') {
            return (
              <Area
                key={s.key}
                yAxisId={axisId}
                type="monotone"
                dataKey={s.key}
                name={s.label}
                stroke={s.color}
                fill={`url(#${uid}-cgrad-${s.key})`}
                strokeWidth={2.2}
              />
            );
          }
          return (
            <Line
              key={s.key}
              yAxisId={axisId}
              type="monotone"
              dataKey={s.key}
              name={s.label}
              stroke={s.color}
              strokeWidth={2.5}
              strokeDasharray={s.strokeDasharray}
              dot={{ r: 3.5, fill: s.color }}
              activeDot={{ r: 5 }}
            />
          );
        })}
      </ComposedChart>
    );
  };

  const renderSingleSeriesMiniChart = (s: InteractiveSeriesConfig) => {
    const unit = s.unit || 'num';
    const commonAxis = (
      <>
        <CartesianGrid strokeDasharray="3 3" stroke="#E8EEEA" />
        <XAxis dataKey={xKey} tick={{ fontSize: 10, fill: '#627569' }} />
        <YAxis
          domain={s.domain}
          tick={{ fontSize: 10, fill: '#627569' }}
          width={56}
          tickFormatter={(v) => formatAxisTick(v, unit)}
        />
        <Tooltip
          contentStyle={{
            borderRadius: 12,
            border: '1px solid #E2E8E5',
            fontSize: 11,
          }}
          formatter={(val) => [formatTooltipValue(val, unit), s.label]}
        />
      </>
    );

    if (style === 'bar') {
      return (
        <BarChart data={data}>
          {commonAxis}
          <Bar dataKey={s.key} name={s.label} fill={s.color} radius={[5, 5, 0, 0]} maxBarSize={24} />
        </BarChart>
      );
    }

    if (style === 'line') {
      return (
        <LineChart data={data}>
          {commonAxis}
          <Line
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={s.color}
            strokeWidth={2.2}
            dot={{ r: 3, fill: s.color }}
          />
        </LineChart>
      );
    }

    if (style === 'area') {
      return (
        <AreaChart data={data}>
          <defs>
            <linearGradient id={`${uid}-split-${s.key}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="5%" stopColor={s.color} stopOpacity={0.28} />
              <stop offset="95%" stopColor={s.color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          {commonAxis}
          <Area
            type="monotone"
            dataKey={s.key}
            name={s.label}
            stroke={s.color}
            fill={`url(#${uid}-split-${s.key})`}
            strokeWidth={2.2}
          />
        </AreaChart>
      );
    }

    // Composed in split mode: crisp bar + subtle trend line
    return (
      <ComposedChart data={data}>
        {commonAxis}
        <Bar
          dataKey={s.key}
          name={s.label}
          fill={s.color}
          fillOpacity={0.24}
          radius={[5, 5, 0, 0]}
          maxBarSize={22}
        />
        <Line
          type="monotone"
          dataKey={s.key}
          name={s.label}
          stroke={s.color}
          strokeWidth={2.2}
          dot={{ r: 3, fill: s.color }}
        />
      </ComposedChart>
    );
  };

  return (
    <div className="bg-white border border-[#E2E8E5] rounded-2xl p-5 flex flex-col">
      {/* Header + Compact Interactive Controls */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-bold text-[#111C15]">{title}</h2>
            {headerMeta}
          </div>
          {subtitle && <p className="text-xs text-[#627569] mt-0.5">{subtitle}</p>}
        </div>

        {/* Right Toolbar: Split/Merge + Chart Style Switcher */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          {canSplit && (
            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              transition={SPRING_TACTILE}
              onClick={() => setMode((m) => (m === 'combined' ? 'split' : 'combined'))}
              title={
                effectiveMode === 'combined'
                  ? 'Pisahkan tiap metrik menjadi kartu grafik tersendiri'
                  : 'Gabungkan semua metrik ke dalam 1 kanvas grafik'
              }
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold border transition-colors ${
                effectiveMode === 'split'
                  ? 'bg-[#EDF3EF] border-[#0B3D2C]/25 text-[#0B3D2C]'
                  : 'bg-[#F6F8F7] border-[#E2E8E5] text-[#4B665A] hover:bg-[#EDF3EF] hover:text-[#0B3D2C]'
              }`}
            >
              {effectiveMode === 'combined' ? (
                <>
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Pisahkan</span>
                </>
              ) : (
                <>
                  <Layers className="w-3.5 h-3.5" />
                  <span>Gabungkan</span>
                </>
              )}
            </motion.button>
          )}

          <div
            role="group"
            aria-label="Pilih style grafik"
            className="inline-flex items-center p-0.5 rounded-xl bg-[#F6F8F7] border border-[#E2E8E5]"
          >
            {STYLE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = style === opt.key;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setStyle(opt.key)}
                  title={`Tampilan ${opt.label}`}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium transition-colors ${
                    active
                      ? 'bg-[#0B3D2C] text-white shadow-xs'
                      : 'text-[#54675B] hover:text-[#111C15]'
                  }`}
                >
                  <Icon className="w-3 h-3 shrink-0" />
                  <span className="hidden xl:inline">{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Chart Canvas Area */}
      {data.length === 0 ? (
        <div className={`${heightClass} flex items-center justify-center text-sm text-[#6B7E72]`}>
          {emptyMessage}
        </div>
      ) : (
        <AnimatePresence mode="wait" initial={false}>
          {effectiveMode === 'combined' ? (
            <motion.div
              key={`combined-${style}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE_IOS }}
              className={`${heightClass} w-full`}
            >
              <ResponsiveContainer width="100%" height="100%">
                {renderCombinedChart()}
              </ResponsiveContainer>
            </motion.div>
          ) : (
            <motion.div
              key={`split-${style}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.2, ease: EASE_IOS }}
              className="grid grid-cols-1 md:grid-cols-2 gap-3.5"
            >
              {series.map((s) => {
                const nums = data.map((row) => Number(row[s.key] || 0));
                const latest = nums[nums.length - 1] ?? 0;
                const aggValue =
                  s.unit === 'temp' || s.unit === 'rh' || s.unit === 'pct'
                    ? nums.length > 0
                      ? nums.reduce((a, b) => a + b, 0) / nums.length
                      : 0
                    : nums.reduce((a, b) => a + b, 0);
                const aggLabel =
                  s.unit === 'temp' || s.unit === 'rh' || s.unit === 'pct'
                    ? 'Rata-rata'
                    : 'Total';

                return (
                  <div
                    key={s.key}
                    className="rounded-2xl border border-[#E6ECE8] bg-[#FAFBF9] p-3.5 flex flex-col gap-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{ backgroundColor: s.color }}
                        />
                        <span className="text-xs font-bold text-[#111C15] truncate">{s.label}</span>
                      </div>
                      <span className="text-[11px] font-mono tabular-nums font-semibold text-[#365246] shrink-0">
                        {aggLabel}: {formatTooltipValue(aggValue, s.unit || 'num')}
                      </span>
                    </div>
                    <div className="h-48 w-full">
                      <ResponsiveContainer width="100%" height="100%">
                        {renderSingleSeriesMiniChart(s)}
                      </ResponsiveContainer>
                    </div>
                    <div className="text-[10px] font-mono tabular-nums text-[#6B7E72] text-right">
                      Periode terakhir: {formatTooltipValue(latest, s.unit || 'num')}
                    </div>
                  </div>
                );
              })}
            </motion.div>
          )}
        </AnimatePresence>
      )}
    </div>
  );
}
