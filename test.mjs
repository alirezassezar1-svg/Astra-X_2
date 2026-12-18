// Node test runner: `node test.mjs` — runs both built-in suites without a browser or server.
import { readFileSync } from 'node:fs';
import { setCropDbSync } from './cropKnowledge.js';
setCropDbSync(JSON.parse(readFileSync(new URL('./cropKnowledgeBase.json', import.meta.url), 'utf8')));
const { runAllAstraVerificationTests } = await import('./testSuite.js');
const { runAllAgriValidationTests } = await import('./agriTestSuite.js');
const results = [...runAllAstraVerificationTests(), ...runAllAgriValidationTests()];
for (const r of results) console.log(`${r.passed ? 'PASS' : 'FAIL'}  ${r.name}${r.passed ? '' : '  -> ' + r.detail}`);
const failed = results.filter((r) => !r.passed).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
