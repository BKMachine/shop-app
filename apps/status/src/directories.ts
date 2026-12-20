import path from 'node:path';

const dataDir = path.join(process.cwd(), 'data');
export const machineStateCacheFile = path.join(dataDir, 'machine-state-cache.json');
