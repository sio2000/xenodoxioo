// Silence non-error console logs in production builds.
// Set SHOW_LOGS=true to override and keep logs in production.
const showLogs = (import.meta.env && (import.meta.env.MODE !== 'production' || import.meta.env.SHOW_LOGS === 'true')) || false;

if (!showLogs) {
  const noop = (..._args: any[]) => {};
  // @ts-ignore
  console.log = noop;
  // @ts-ignore
  console.info = noop;
  // @ts-ignore
  console.debug = noop;
}

export {};
