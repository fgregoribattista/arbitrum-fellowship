import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { collectSnapshot, type MetricSnapshot } from './metrics.js';
import { renderTable } from './display.js';

// Resolve --phase=<value> from CLI args (default: idle)
const phaseArg = process.argv.find((a) => a.startsWith('--phase='));
const rawPhase = phaseArg?.split('=')[1];
const VALID_PHASES = ['idle', 'load', 'cooldown'] as const;
type Phase = (typeof VALID_PHASES)[number];

function isValidPhase(v: string | undefined): v is Phase {
  return VALID_PHASES.includes(v as Phase);
}

const phase: Phase = isValidPhase(rawPhase) ? rawPhase : 'idle';

const snapshots: MetricSnapshot[] = [];

// Write CSV on SIGINT (Ctrl-C) before exiting
process.on('SIGINT', () => {
  const dir = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', 'output');
  fs.mkdirSync(dir, { recursive: true });

  const filename = `metrics-${new Date().toISOString().replace(/[:.]/g, '-')}.csv`;
  const filepath = path.join(dir, filename);

  const header = 'timestamp,phase,l2Block,l1Block,l1BaseFeeGwei,l2GasPriceGwei,blockFillPct\n';
  const rows = snapshots
    .map(
      (s) =>
        `${s.timestamp.toISOString()},${s.phase},${s.l2Block},${s.l1Block},${s.l1BaseFeeGwei},${s.l2GasPriceGwei},${s.blockFillPct.toFixed(2)}`,
    )
    .join('\n');

  fs.writeFileSync(filepath, header + rows);
  console.log(`\nMetrics saved to: ${filepath}`);
  process.exit(0);
});

// Main polling loop — collect every 3 s
console.log(`Starting monitor (phase=${phase}). Press Ctrl-C to export CSV.`);

async function loop(): Promise<void> {
  while (true) {
    try {
      const snap = await collectSnapshot(phase);
      snapshots.push(snap);
      renderTable(snapshots);
    } catch (err) {
      // Surface RPC errors without crashing the loop
      console.error('Error collecting snapshot:', err);
    }
    await new Promise((resolve) => setTimeout(resolve, 3000));
  }
}

await loop();
