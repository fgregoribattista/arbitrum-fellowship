import { createPublicClient, http } from 'viem';

export const l2Client = createPublicClient({
  transport: http('http://localhost:8547'),
});

export const l1Client = createPublicClient({
  transport: http('http://localhost:8545'),
});
