// Vercel calls this one once an hour (vercel.json, "schedules"). With that trigger it has no
// public address, so nobody else can call it. See decision D-615.
export { default } from '../dist/remind.js';
