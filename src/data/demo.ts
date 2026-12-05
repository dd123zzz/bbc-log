/** Demo mode is on unless VITE_DEMO is exactly "false". */
export const isDemo = import.meta.env.VITE_DEMO !== 'false';
