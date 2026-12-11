import { styleText } from 'node:util';
import type { Result, Row } from './analyze.ts';
import type { Verdict } from './score.ts';

const LABEL: Record<Verdict, string> = { remove: 'REMOVE', inline: 'INLINE', review: 'REVIEW', keep: 'KEEP' };
const COLOR = { remove: 'red', inline: 'yellow', review: 'cyan', keep: 'dim' } as const;

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

function usageCell(r: Row): string {
  const n = r.exports.length;
  if (n === 0) return r.ambiguous ? '?' : '-';
  const names = r.exports.slice(0, 2).join(', ') + (n > 2 ? ', …' : '');
  return `${n}${r.ambiguous ? '+?' : ''} (${names})`;
}

export function renderTable(res: Result): string {
  const head = ['package', 'verdict', 'usage', 'transitive', 'size', 'risk'];
  const body = res.rows.map((r) => [
    r.name + (r.dev ? ' (dev)' : ''),
    LABEL[r.verdict],
    usageCell(r),
    String(r.transitiveCount),
    formatBytes(r.size),
    r.risk.join(' '),
  ]);
  const widths = head.map((h, c) => Math.max(h.length, ...body.map((row) => row[c].length)));
  const line = (cells: string[]): string => cells.map((cell, c) => cell.padEnd(widths[c])).join('  ').trimEnd();
  const lines = [
    styleText('bold', line(head)),
    ...body.map((cells, i) => {
      const v = res.rows[i].verdict;
      const padded = line(cells);
      const at = widths[0] + 2;
      return padded.slice(0, at) + styleText(COLOR[v], cells[1].padEnd(widths[1])) + padded.slice(at + widths[1]);
    }),
    '',
  ];
  const s = res.summary;
  if (s.removable === 0) lines.push('No dependency to remove or inline.');
  else {
    lines.push(`${s.removable}/${s.total} dependencies can be removed or inlined`);
    lines.push(styleText('bold', `→ ${s.freedPackages} fewer packages, ${formatBytes(s.freedBytes)} less.`));
  }
  const next = res.nextSteps;
  if (next.remove || next.inlinePrompt) lines.push('', styleText('bold', 'Next steps'));
  if (next.remove) {
    lines.push('', 'Remove the unused ones (depless fix asks before running it):');
    lines.push(`  ${next.remove}`, '  npx depless fix');
  }
  if (next.inlinePrompt) {
    lines.push('', 'Inline the small ones: paste this into your coding agent (Claude Code, Codex, Cursor):', '');
    lines.push(...next.inlinePrompt.split('\n').map((l) => styleText('dim', `  ${l}`)));
  }
  return lines.join('\n');
}
