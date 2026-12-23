/*
 * The only two parts of the Sentry package we use. errors.ts loads this file on demand.
 * Loading the package itself on demand would bring all of it: 147 KB instead of about 30.
 */
export { captureException, init } from '@sentry/browser';
