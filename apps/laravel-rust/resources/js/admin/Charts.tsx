interface Point {
    label: string;
    value: number;
}

interface LineChartProps {
    points: Point[];
    height?: number;
}

export function LineChart({ points, height = 220 }: LineChartProps) {
    const width = 760;
    const padding = { top: 16, right: 16, bottom: 28, left: 44 };
    const innerWidth = width - padding.left - padding.right;
    const innerHeight = height - padding.top - padding.bottom;
    const max = Math.max(1, ...points.map((point) => point.value));
    const stepX = points.length > 1 ? innerWidth / (points.length - 1) : 0;

    const coords = points.map((point, index) => ({
        x: padding.left + index * stepX,
        y: padding.top + innerHeight - (point.value / max) * innerHeight,
    }));

    const line = coords.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`).join(' ');
    const area = [
        `${padding.left},${padding.top + innerHeight}`,
        ...coords.map((point) => `${point.x.toFixed(1)},${point.y.toFixed(1)}`),
        `${padding.left + innerWidth},${padding.top + innerHeight}`,
    ].join(' ');
    const ticks = [0, 0.5, 1];
    const labelIndexes = points.length > 0 ? [0, Math.floor((points.length - 1) / 2), points.length - 1] : [];

    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="h-auto w-full" role="img" aria-label="Clicks per day">
            {ticks.map((tick) => {
                const y = padding.top + innerHeight - tick * innerHeight;

                return (
                    <g key={tick}>
                        <line x1={padding.left} x2={width - padding.right} y1={y} y2={y} stroke="rgba(148,163,184,0.15)" />
                        <text x={padding.left - 8} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                            {Math.round(max * tick)}
                        </text>
                    </g>
                );
            })}
            <polygon points={area} fill="rgba(251,191,36,0.12)" />
            <polyline points={line} fill="none" stroke="#fbbf24" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
            {coords.map((point, index) => (
                <circle key={index} cx={point.x} cy={point.y} r="3" fill="#0f172a" stroke="#fbbf24" strokeWidth="2" />
            ))}
            {labelIndexes.map((index) => {
                const point = coords[index];
                const anchor = index === 0 ? 'start' : index === points.length - 1 ? 'end' : 'middle';

                return (
                    <text key={index} x={point.x} y={height - 8} textAnchor={anchor} fontSize="10" fill="#64748b">
                        {points[index]?.label.slice(5)}
                    </text>
                );
            })}
        </svg>
    );
}

interface BarListProps {
    items: { label: string; sublabel?: string; value: number }[];
    emptyLabel: string;
}

export function BarList({ items, emptyLabel }: BarListProps) {
    const max = Math.max(1, ...items.map((item) => item.value));

    if (items.length === 0) {
        return <p className="py-8 text-center text-sm text-slate-500">{emptyLabel}</p>;
    }

    return (
        <ul className="flex flex-col gap-3">
            {items.map((item) => (
                <li key={`${item.label}-${item.sublabel ?? ''}`}>
                    <div className="mb-1 flex items-baseline justify-between gap-3 text-sm">
                        <span className="truncate font-medium text-slate-200" title={item.label}>
                            {item.label}
                        </span>
                        <span className="font-mono text-xs text-amber-300">{item.value.toLocaleString('en-US')}</span>
                    </div>
                    <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                        <div
                            className="h-full rounded-full bg-gradient-to-r from-amber-500 to-amber-300"
                            style={{ width: `${Math.max(4, (item.value / max) * 100)}%` }}
                        />
                    </div>
                    {item.sublabel && <p className="mt-1 truncate text-xs text-slate-500">{item.sublabel}</p>}
                </li>
            ))}
        </ul>
    );
}
