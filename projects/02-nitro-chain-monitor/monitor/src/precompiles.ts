import { type PublicClient, decodeAbiParameters, parseAbiParameters } from 'viem';
import { fileURLToPath } from 'url';
import { l1Client, l2Client } from './clients.js';

// ArbSys precompile — 0x64 — exposes L2-specific block/tx info
const ARBSYS = '0x0000000000000000000000000000000000000064' as const;

// ArbGasInfo precompile — 0x6c — exposes L1/L2 fee components
const ARB_GAS_INFO = '0x000000000000000000000000000000000000006c' as const;

export async function getL2BlockNumber(client: PublicClient): Promise<bigint> {
  const { data } = await client.call({
    to: ARBSYS,
    // ArbSys.arbBlockNumber() selector
    data: '0xa3b1b31d',
  });
  if (!data) throw new Error('No data returned from ArbSys.arbBlockNumber()');
  const [value] = decodeAbiParameters(parseAbiParameters('uint256'), data);
  return value;
}

export async function getL1BaseFee(client: PublicClient): Promise<bigint> {
  const { data } = await client.call({
    to: ARB_GAS_INFO,
    // ArbGasInfo.getL1BaseFeeEstimate() selector
    data: '0xf5d6ded7',
  });
  if (!data) throw new Error('No data returned from ArbGasInfo.getL1BaseFeeEstimate()');
  const [value] = decodeAbiParameters(parseAbiParameters('uint256'), data);
  return value;
}

export async function getL2MinGasPrice(client: PublicClient): Promise<bigint> {
  const { data } = await client.call({
    to: ARB_GAS_INFO,
    // ArbGasInfo.getMinimumGasPrice() selector
    data: '0xf918379a',
  });
  if (!data) throw new Error('No data returned from ArbGasInfo.getMinimumGasPrice()');
  const [value] = decodeAbiParameters(parseAbiParameters('uint256'), data);
  return value;
}

export async function getSpeedLimitPerSecond(client: PublicClient): Promise<bigint> {
  const { data } = await client.call({
    to: ARB_GAS_INFO,
    // ArbGasInfo.getGasAccountingParams() → (uint64 speedLimitPerSecond, uint64 gasPoolMax, uint64 maxTxGasLimit)
    data: '0x612af178',
  });
  if (!data) throw new Error('No data returned from ArbGasInfo.getGasAccountingParams()');
  const [speedLimit] = decodeAbiParameters(parseAbiParameters('uint64, uint64, uint64'), data);
  return BigInt(speedLimit);
}

export async function getBlockFill(
  client: PublicClient,
  fromBlock?: bigint,
): Promise<{ gasUsed: bigint; fillPct: number }> {
  // block.gasLimit in Nitro is ~10^15 (theoretical sequencer max), not a real
  // congestion signal. The correct denominator is the ArbGas speed limit:
  //   fillPct = sumGasUsed(per timestamp bucket) / speedLimitPerSecond * 100
  //
  // Nitro's sequencer can produce multiple blocks per second under load.
  // block.timestamp has 1-second resolution, so consecutive blocks sharing the
  // same timestamp belong to the same "sequencer second". We group by timestamp
  // and sum gasUsed before dividing by speedLimit.
  //
  // The old per-block delta approach broke here: when two consecutive blocks
  // share a timestamp, deltaSeconds = 0 and the guard returned fillPct = 0 for
  // the second block, silently discarding its gasUsed from the peak calculation.
  // Example (blocks 3732-3735, all timestamp 0x6a676e29): old code reported
  // 30.37% (one block, 2,125,900 gas) vs real 62.9% (sum 4,400,067 gas).
  const [latestBlock, speedLimit] = await Promise.all([
    client.getBlock({ blockTag: 'latest' }),
    getSpeedLimitPerSecond(client),
  ]);

  if (speedLimit === 0n) return { gasUsed: 0n, fillPct: 0 };

  // Cap the scan window at 50 blocks to avoid expensive first-call scans.
  const scanFrom =
    fromBlock === undefined || latestBlock.number === null
      ? latestBlock.number
      : fromBlock + 1n > latestBlock.number
      ? latestBlock.number
      : latestBlock.number - fromBlock > 50n
      ? latestBlock.number - 50n
      : fromBlock + 1n;

  if (scanFrom === null || scanFrom >= latestBlock.number!) {
    // Single-block case: this block is the sole representative of its timestamp.
    // Denominator is always 1 second — each distinct timestamp = one sequencer second.
    const fillPct = (Number(latestBlock.gasUsed) / Number(speedLimit)) * 100;
    return { gasUsed: latestBlock.gasUsed, fillPct };
  }

  // --- Multi-block scan: group blocks by timestamp ---
  // Each distinct timestamp value represents exactly one sequencer second.
  // gasUsed is summed across all blocks sharing a timestamp before computing fill.
  //
  // Edge case — first partial group: blocks at scanFrom may share a timestamp
  // with anchorBlock (scanFrom-1). anchorBlock's gasUsed is intentionally
  // excluded: it was counted by the prior poll's scan window. The fill for this
  // first group is therefore a lower bound for that second. Since we report only
  // the peak, this matters only if the partial group happens to be the busiest
  // second — in that case we slightly undercount. Acceptable by design: correct
  // double-counting avoidance takes priority over a marginal peak overestimate.
  const groups = new Map<bigint, bigint>(); // timestamp → cumulative gasUsed

  for (let n = scanFrom; n <= latestBlock.number!; n++) {
    const block = await client.getBlock({ blockNumber: n });
    const prev = groups.get(block.timestamp) ?? 0n;
    groups.set(block.timestamp, prev + block.gasUsed);
  }

  // Find the timestamp bucket with peak fill.
  let peakFillPct = 0;
  let peakGasUsed = 0n;
  for (const [, sumGasUsed] of groups) {
    const fillPct = (Number(sumGasUsed) / Number(speedLimit)) * 100;
    if (fillPct > peakFillPct) {
      peakFillPct = fillPct;
      peakGasUsed = sumGasUsed;
    }
  }

  return { gasUsed: peakGasUsed, fillPct: peakFillPct };
}

// Run as standalone smoke test: `tsx src/precompiles.ts`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log('--- L2 (localhost:8547) ---');
  const l2Block = await getL2BlockNumber(l2Client);
  console.log('L2 block number:', l2Block);

  const l1Fee = await getL1BaseFee(l2Client);
  console.log('L1 base fee (wei):', l1Fee);

  const l2Gas = await getL2MinGasPrice(l2Client);
  console.log('L2 min gas price (wei):', l2Gas);

  const fill = await getBlockFill(l2Client);
  console.log('Block fill:', fill);

  console.log('\n--- L1 (localhost:8545) ---');
  const l1Block = await l1Client.getBlockNumber();
  console.log('L1 block number:', l1Block);
}
