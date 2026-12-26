import fs from 'node:fs';
import { HardrestAgent } from '../dist/agent.js';
import { createToolPolicy } from '../dist/tools.js';

const profileArg = process.argv.indexOf('--profile');
const profile = profileArg >= 0 ? process.argv[profileArg + 1] : '';
if (!['griphub', 'local'].includes(profile)) {
  console.error('Specify --profile griphub or --profile local.');
  process.exit(2);
}
const baseURL =
  process.env.HARDREST_BASE_URL ||
  (profile === 'griphub' ? 'https://griphubrouter.web.id/v1' : 'http://127.0.0.1:8080/v1');
const model = process.env.HARDREST_MODEL;
const apiKey = process.env.HARDREST_API_KEY || (profile === 'local' ? 'hardrest-local-no-key' : '');
const configuredTimeout = Number(process.env.OPEND_LIVE_EVAL_TIMEOUT_MS || 120_000);
const caseTimeoutMs =
  Number.isFinite(configuredTimeout) && configuredTimeout > 0 ? configuredTimeout : 120_000;
if (!model || (profile === 'griphub' && !apiKey)) {
  console.error(
    'Set HARDREST_MODEL and the normal profile environment variables. Never put credentials in result files.'
  );
  process.exit(2);
}
const cases = JSON.parse(fs.readFileSync(new URL('../evals/live-cases.json', import.meta.url)));
const results = [];
let baseOrigin = baseURL;
try {
  baseOrigin = new URL(baseURL).origin;
} catch {
  /* retain the invalid value for diagnostics */
}
for (const item of cases) {
  try {
    let output = '';
    const agent = new HardrestAgent({
      apiKey,
      baseUrl: baseURL,
      model,
      maxRetries: 1,
      toolPolicy: createToolPolicy({ workspaceRoot: process.cwd() }),
      onContent: (text) => {
        output += text;
      },
      onToolEnd: (name, result) => {
        output += `\n${name}: ${result}`;
      },
      onConfirm: async () => false
    });
    let timer;
    await Promise.race([
      agent.chat(item.prompt),
      new Promise((_, reject) => {
        timer = setTimeout(
          () => reject(new Error(`Live evaluation case timed out after ${caseTimeoutMs}ms`)),
          caseTimeoutMs
        );
      })
    ]).finally(() => clearTimeout(timer));
    results.push({
      id: item.id,
      status: output.toLowerCase().includes(item.grade.contains.toLowerCase())
        ? 'passed'
        : 'failed',
      evidence: output.slice(0, 500)
    });
  } catch (error) {
    results.push({ id: item.id, status: 'failed', evidence: String(error.message || error) });
  }
}
const report = {
  profile,
  baseURL: baseOrigin,
  model,
  generatedAt: new Date().toISOString(),
  results
};
const output = new URL(`../evals/results/live-${profile}.json`, import.meta.url);
fs.writeFileSync(output, JSON.stringify(report, null, 2) + '\n');
console.log(
  `${results.filter((item) => item.status === 'passed').length}/${results.length} live cases passed; wrote ${output.pathname}`
);
process.exit(results.every((item) => item.status === 'passed') ? 0 : 1);
