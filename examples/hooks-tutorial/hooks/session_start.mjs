import { readFileSync } from 'node:fs';

let raw = '';
try {
  raw = readFileSync(0, 'utf8');
} catch {
  /* ignore */
}
const input = JSON.parse(raw || '{}');
console.log(
  JSON.stringify({
    additionalContext: `hooks-tutorial SessionStart source=${input.source ?? 'unknown'} session=${input.sessionId ?? ''}`,
  }),
);
