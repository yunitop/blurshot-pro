#!/usr/bin/env node
/**
 * Generate an offline BlurShot Pro license key from any seed
 * (order id, buyer email, or a reviewer label).
 *
 * Usage: node scripts/gen-key.mjs "<seed>"
 */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const P = require('../src/lib/pro.js');

const seed = process.argv.slice(2).join(' ').trim();
if (!seed) {
  console.error('Usage: node scripts/gen-key.mjs "<seed / order id / buyer email>"');
  process.exit(1);
}
console.log(P.generateKey(seed));
