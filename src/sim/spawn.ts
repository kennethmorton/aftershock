// Starts the physics worker. The one-file build swaps this for one that starts it from the page itself.
export const spawnWorker = () => new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
