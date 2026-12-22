import { createWorkerApp } from './app';
import type { Env } from './types';

export { createWorkerApp } from './app';
export { AccountEventsDO } from './eventsDo';

export default createWorkerApp() satisfies ExportedHandler<Env>;
