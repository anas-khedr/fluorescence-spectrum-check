import React, { useEffect, useRef, useState } from 'react';
import type { Analysis } from './analysis';

type Props = { result: Analysis; rawCurve?: { wavelength: number; intensity: number }[] | null; showRaw?: boolean };

const niceTicks = (min: number, max: number, count: number): number[] => {
    const span = max - min;
    if (!(span > 0)) return [min];
    const rough = span / count;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const candidates = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude);
    const step = candidates.find((value) => value >= rough) ?? candidates[candidates.length - 1];
    const ticks: number[] = [];
    for (let value = Math.ceil(min / step) * step; value <= max + 1e-9; value += step) ticks.push(Number(value.toFixed(4)));
    return ticks;
};

export function SpectrumChart({ result, rawCurve, showRaw }: Props) {
    const box = useRef<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(320);

    useEffect(() => {
        const element = box.current;
        if (!element || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver((entries) => {
            const next = entries[0]?.contentRect.width;
            if (next && next > 160) setWidth(Math.round(next));
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const compact = width < 460;
    const height = compact ? 232 : 288;
    const pad = { top: 26, right: 14, bottom: compact ? 42 : 40, left: compact ? 34 : 42 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const { curve, metrics, halfMax, baseline } = result;
    const firstWl = curve[0].wavelength;
    const lastWl = curve[curve.length - 1].wavelength;
    const top = Math.max(...curve.map((point) => point.intensity));
    const yMax = top * 1.1 || 1;

    const sx = (wavelength: number) => pad.left + ((wavelength - firstWl) / (lastWl - firstWl || 1)) * plotW;
    const sy = (value: number) => pad.top + plotH - (Math.max(0, value) / yMax) * plotH;

    const stride = Math.max(1, Math.ceil(curve.length / 1600));
    const drawn = stride === 1 ? curve : curve.filter((_, index) => index % stride === 0);
    const line = drawn
        .map((point, index) => `${index === 0 ? 'M' : 'L'}${sx(point.wavelength).toFixed(1)},${sy(point.intensity).toFixed(1)}`)
        .join(' ');
    const area = `${line} L${sx(lastWl).toFixed(1)},${(pad.top + plotH).toFixed(1)} L${sx(firstWl).toFixed(1)},${(pad.top + plotH).toFixed(1)} Z`;

    const rawPath = (() => {
        if (!showRaw || !rawCurve || rawCurve.length < 2) return null;
        const stride = Math.max(1, Math.ceil(rawCurve.length / 1600));
        const points = rawCurve.filter((_, index) => index % stride === 0);
        return points
            .map((point, index) => `${index === 0 ? 'M' : 'L'}${sx(point.wavelength).toFixed(1)},${sy(point.intensity).toFixed(1)}`)
            .join(' ');
    })();
    const xTicks = niceTicks(firstWl, lastWl, compact ? 4 : 6);
    const peakX = sx(metrics.lambdaMax);
    const peakY = sy(metrics.intensityAtMax);
    const peakLabelRight = peakX < pad.left + plotW * 0.62;

    return (
        <div className="chart" ref={box}>
            <svg
                viewBox={`0 0 ${width} ${height}`}
                width="100%"
                height={height}
                role="img"
                aria-label={`Emission spectrum from ${firstWl} to ${lastWl} nanometres, maximum at ${metrics.lambdaMax.toFixed(1)} nanometres`}
            >
                <defs>
                    <linearGradient id="curveFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.18" />
                        <stop offset="100%" stopColor="var(--accent)" stopOpacity="0.02" />
                    </linearGradient>
                </defs>

                {[0, 0.5, 1].map((fraction) => (
                    <g key={`y${fraction}`}>
                        <line
                            x1={pad.left}
                            x2={pad.left + plotW}
                            y1={sy(fraction * top)}
                            y2={sy(fraction * top)}
                            stroke="var(--line)"
                            strokeWidth="1"
                        />
                        <text x={pad.left - 8} y={sy(fraction * top) + 4} textAnchor="end" className="chart-tick">
                            {`${Math.round(fraction * 100)}%`}
                        </text>
                    </g>
                ))}

                {xTicks.map((value) => (
                    <text key={`x${value}`} x={sx(value)} y={pad.top + plotH + 20} textAnchor="middle" className="chart-tick">
                        {value}
                    </text>
                ))}
                <text x={pad.left + plotW} y={pad.top + plotH + 34} textAnchor="end" className="chart-axis">
                    wavelength (nm)
                </text>

                <line
                    x1={sx(firstWl)}
                    y1={sy(baseline.start)}
                    x2={sx(lastWl)}
                    y2={sy(baseline.end)}
                    stroke="var(--ink-3)"
                    strokeWidth="1"
                    strokeDasharray="4 5"
                />

                {rawPath ? <path d={rawPath} fill="none" stroke="var(--muted)" strokeWidth="1.1" strokeOpacity="0.55" strokeLinejoin="round" /> : null}
                <path d={area} fill="url(#curveFill)" />
                <path d={line} fill="none" stroke="var(--accent)" strokeWidth={compact ? 2 : 2.2} strokeLinejoin="round" strokeLinecap="round" />

                {halfMax !== null && metrics.fwhmLeft !== null && metrics.fwhmRight !== null ? (
                    <g>
                        <line
                            x1={sx(metrics.fwhmLeft)}
                            y1={sy(halfMax)}
                            x2={sx(metrics.fwhmRight)}
                            y2={sy(halfMax)}
                            stroke="var(--ink-2)"
                            strokeWidth="1.5"
                        />
                        <line x1={sx(metrics.fwhmLeft)} y1={sy(halfMax) - 5} x2={sx(metrics.fwhmLeft)} y2={sy(halfMax) + 5} stroke="var(--ink-2)" strokeWidth="1.5" />
                        <line x1={sx(metrics.fwhmRight)} y1={sy(halfMax) - 5} x2={sx(metrics.fwhmRight)} y2={sy(halfMax) + 5} stroke="var(--ink-2)" strokeWidth="1.5" />
                        <text
                            x={Math.min(Math.max((sx(metrics.fwhmLeft) + sx(metrics.fwhmRight)) / 2, pad.left + 30), pad.left + plotW - 30)}
                            y={sy(halfMax) + 17}
                            textAnchor="middle"
                            className="chart-mark"
                        >
                            {`FWHM ${metrics.fwhm?.toFixed(1)} nm`}
                        </text>
                    </g>
                ) : null}

                <line x1={peakX} y1={pad.top + plotH} x2={peakX} y2={peakY} stroke="var(--accent)" strokeWidth="1" strokeDasharray="3 4" opacity="0.55" />
                <circle cx={peakX} cy={peakY} r="4.5" fill="var(--accent)" stroke="var(--surface)" strokeWidth="2" />
                <text
                    x={peakX + (peakLabelRight ? 10 : -10)}
                    y={peakY - 12}
                    textAnchor={peakLabelRight ? 'start' : 'end'}
                    className="chart-peak"
                >
                    {`${metrics.lambdaMax.toFixed(1)} nm`}
                </text>
            </svg>
        </div>
    );
}
