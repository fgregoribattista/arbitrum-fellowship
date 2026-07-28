import { l1Client, l2Client } from './clients.js';
import {
  getL2BlockNumber,
  getL1BaseFee,
  getL2MinGasPrice,
  getBlockFill,
} from './precompiles.js';

// Track the last L2 block seen so getBlockFill can scan all new blocks between polls
let lastSeenL2Block: bigint | undefined;

export interface MetricSnapshot {
  timestamp: Date;
  l2Block: bigint;
  l1Block: bigint;
  l1BaseFeeGwei: number;
  l2GasPriceGwei: number;
  blockFillPct: number;
  phase: 'idle' | 'load' | 'cooldown';
}

export async function collectSnapshot(
  phase: MetricSnapshot['phase'],
): Promise<MetricSnapshot> {
  // Capture fromBlock before awaiting so the scan window is anchored to the
  // previous poll, not the current one.
  const fromBlock = lastSeenL2Block;

  const [l2Block, l1Block, l1BaseFee, l2MinGasPrice, blockFill] =
    await Promise.all([
      getL2BlockNumber(l2Client),
      l1Client.getBlockNumber(),
      getL1BaseFee(l2Client),
      getL2MinGasPrice(l2Client),
      getBlockFill(l2Client, fromBlock),
    ]);

  lastSeenL2Block = l2Block;

  return {
    timestamp: new Date(),
    l2Block,
    l1Block,
    // Convert wei → gwei: cast to Number first to preserve sub-gwei precision
    l1BaseFeeGwei: Number(l1BaseFee) / 1_000_000_000,
    l2GasPriceGwei: Number(l2MinGasPrice) / 1_000_000_000,
    blockFillPct: blockFill.fillPct,
    phase,
  };
}
