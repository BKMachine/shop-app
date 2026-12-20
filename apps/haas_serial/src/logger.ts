import { createAppLogger } from '@repo/utilities/logger';

const { logger } = createAppLogger('haas_serial', { debug: Boolean(process.env.DEBUG) });

export default logger;
