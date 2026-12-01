// TEMP: evaluate an expression in the running Android WebView over CDP.
import { chromium } from 'playwright-core';

const expression = process.argv[2];
const browser = await chromium.connectOverCDP('http://127.0.0.1:9222');
const contexts = browser.contexts();
let page = null;
for (const ctx of contexts) {
  for (const candidate of ctx.pages()) {
    if (candidate.url().includes('localhost') || candidate.url().startsWith('file:')) page = candidate;
  }
}
if (!page) page = contexts[0].pages()[0];
const out = await page.evaluate(expression);
console.log(JSON.stringify(out, null, 2));
process.exit(0);
