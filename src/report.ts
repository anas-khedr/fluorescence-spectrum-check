export const REPORT_CSS = `
:root { color-scheme: light; }
* { box-sizing: border-box; }
body { margin: 0; background: #f2f1ee; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; color: #14161a; }
.rep-doc { --accent: #0b7a6b; --em: #a8721c; --line: #dcdad4; --ink-3: #8b9095; --faint: #6b7076; --ink-2: #2b3036;
  background: #fff; color: #14161a; width: 100%; max-width: 760px; margin: 0 auto; padding: 40px 44px 48px; font-size: 12.5px; line-height: 1.5; }
.rep-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; border-bottom: 2px solid #14161a; padding-bottom: 12px; }
.rep-kicker { font-size: 10.5px; letter-spacing: 0.12em; text-transform: uppercase; color: #5c626b; }
.rep-title { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin: 4px 0 2px; }
.rep-sub { font-size: 12px; color: #4a505a; }
.rep-stamp { text-align: right; font-size: 11px; color: #5c626b; word-break: break-word; max-width: 45%; }
.rep-section { margin-top: 22px; }
.rep-h { font-size: 10.5px; letter-spacing: 0.12em; text-transform: uppercase; color: #5c626b; margin-bottom: 6px; }
.rep-conditions { display: grid; grid-template-columns: 1fr 1fr; gap: 2px 24px; font-size: 12px; }
.rep-conditions div { display: flex; justify-content: space-between; gap: 12px; border-bottom: 1px solid #e7e6e2; padding: 3px 0; }
.rep-conditions dt, .rep-conditions span:first-child { color: #5c626b; }
.rep-conditions b { font-weight: 600; }
.rep-hero { display: flex; align-items: baseline; gap: 8px; margin: 2px 0 10px; }
.rep-hero strong { font-size: 40px; font-weight: 700; letter-spacing: -0.03em; }
.rep-hero span { font-size: 14px; color: #4a505a; }
table.rep-metrics { width: 100%; border-collapse: collapse; font-size: 12.5px; }
table.rep-metrics th { text-align: left; font-weight: 400; color: #5c626b; padding: 5px 0; border-bottom: 1px solid #e7e6e2; }
table.rep-metrics td { text-align: right; font-variant-numeric: tabular-nums; padding: 5px 0; border-bottom: 1px solid #e7e6e2; font-weight: 600; word-break: break-word; }
.rep-chart { margin-top: 6px; }
.rep-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.rep-doc .chart-tick { fill: #6b7076; font-size: 10.5px; font-variant-numeric: tabular-nums; }
.rep-doc .chart-axis { fill: #6b7076; font-size: 10.5px; }
.rep-doc .chart-mark { fill: #2b3036; font-size: 11px; font-weight: 500; }
.rep-doc .chart-peak { fill: #0b7a6b; font-size: 12px; font-weight: 600; }
.rep-finding { border-left: 3px solid #d8d6d0; padding: 6px 0 6px 12px; margin-bottom: 10px; }
.rep-finding.is-flagged { border-left-color: #b06a00; }
.rep-check { border-left: 3px solid #cfd6cc; padding: 4px 0 4px 12px; margin-bottom: 10px; }
.rep-check.is-flagged { border-left-color: #b06a00; }
.rep-check-state { font-size: 10.5px; letter-spacing: 0.08em; text-transform: uppercase; color: #4a505a; white-space: nowrap; }
.rep-check p { margin: 3px 0 0; font-size: 12px; color: #3d434c; }
.rep-finding-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; }
.rep-finding-title { font-weight: 600; font-size: 12.5px; }
.rep-finding-tag { font-size: 10px; letter-spacing: 0.08em; text-transform: uppercase; color: #5c626b; }
.rep-decision { font-size: 11px; text-transform: uppercase; letter-spacing: 0.08em; font-weight: 600; color: #1c6b57; }
.rep-decision.is-rejected { color: #8a3b2e; }
.rep-decision.is-open { color: #8a6a1e; }
.rep-finding p { margin: 3px 0 0; font-size: 12px; color: #3d434c; }
.rep-body { margin: 4px 0 0; font-size: 12.5px; color: #3d434c; }
.rep-cap { margin: 6px 0 0; font-size: 11px; color: #5c626b; }
.rep-note { margin-top: 22px; padding-top: 12px; border-top: 1px solid #e7e6e2; font-size: 11px; color: #5c626b; }
.rep-note strong { color: #14161a; }
@media (max-width: 560px) {
  .rep-doc { padding: 24px 18px 28px; font-size: 12px; }
  .rep-head { flex-direction: column; gap: 6px; }
  .rep-stamp { text-align: left; max-width: none; }
  .rep-title { font-size: 20px; }
  .rep-hero strong { font-size: 32px; }
  .rep-conditions { grid-template-columns: 1fr; }
  .rep-finding-head { flex-direction: column; gap: 2px; }
}
@media print {
  body { background: #fff; }
  .rep-doc { max-width: none; padding: 0; }
}
`;

export const escapeHtml = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const buildReportDocument = (title: string, bodyHtml: string): string =>
    `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>${REPORT_CSS}</style>
</head>
<body>${bodyHtml}</body>
</html>`;
