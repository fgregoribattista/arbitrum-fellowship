import chalk from 'chalk';
import Table from 'cli-table3';
import { type MetricSnapshot } from './metrics.js';

const PHASE_COLOR: Record<MetricSnapshot['phase'], chalk.Chalk> = {
  idle: chalk.cyan,
  load: chalk.yellow,
  cooldown: chalk.green,
};

// Values < 1 gwei are shown in wei with thousands separator to avoid scientific
// notation and make the L1/L2 contrast obvious (e.g. 130 wei vs 100,000,000 wei).
function formatGwei(gwei: number): string {
  if (gwei === 0) return '0';
  if (gwei < 1) return `${Math.round(gwei * 1_000_000_000).toLocaleString('en-US')} wei`;
  return gwei.toFixed(2);
}

export function renderTable(snapshots: MetricSnapshot[]): void {
  console.clear();

  const table = new Table({
    head: ['Time', 'Phase', 'L2 Block', 'L1 Block', 'L1 Fee', 'L2 Gas', 'Fill%'],
    style: { head: ['bold'] },
  });

  // Show only the most recent 20 entries
  const recent = snapshots.slice(-20);

  for (const snap of recent) {
    const color = PHASE_COLOR[snap.phase];
    table.push([
      color(snap.timestamp.toLocaleTimeString()),
      color(snap.phase),
      color(snap.l2Block.toString()),
      color(snap.l1Block.toString()),
      color(formatGwei(snap.l1BaseFeeGwei)),
      color(formatGwei(snap.l2GasPriceGwei)),
      color(snap.blockFillPct.toFixed(2)),
    ]);
  }

  console.log(table.toString());
}
