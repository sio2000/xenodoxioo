// Silence non-error logs in production unless explicitly enabled.
// Enable logs with SHOW_LOGS=true or when NODE_ENV !== 'production'.
const showLogs = process.env.SHOW_LOGS === 'true' || process.env.NODE_ENV !== 'production';

if (!showLogs) {
  const noop = (..._args: any[]) => {};
  // Only silence verbose/info/debug logs. Keep warn/error for visibility of real problems.
  // eslint-disable-next-line @typescript-eslint/ban-ts-comment
  // @ts-ignore
  console.log = noop;
  // @ts-ignore
  console.info = noop;
  // @ts-ignore
  console.debug = noop;
}

export {};
