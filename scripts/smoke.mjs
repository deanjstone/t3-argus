// Fixed browser smoke test for a built t3-argus frontend. Fixed assertions only: no model judges a screenshot.
// usage: node smoke.mjs <base-url> [pairing-url]
// The pairing URL is the one the T3 server prints at startup; opening it signs this browser in,
// as a person would. Without it the app shows its sign-in screen and the checks cannot pass.
// Run from a directory where `playwright` is installed (the release workflow copies this file there).
import { chromium } from "playwright";

const baseUrl = process.argv[2];
const pairingUrl = process.argv[3];
if (!baseUrl) {
  console.error("usage: node smoke.mjs <base-url> [pairing-url]");
  process.exit(2);
}

const consoleErrors = [];
const failures = [];

const expectVisible = async (page, description, locator) => {
  try {
    await locator.first().waitFor({ state: "visible", timeout: 30_000 });
    console.log(`ok: ${description}`);
  } catch {
    failures.push(description);
    console.error(`FAIL: ${description}`);
    const visibleText = await page.evaluate(() => document.body.innerText).catch(() => "");
    console.error(`  page text: ${visibleText.slice(0, 500).replace(/\s+/g, " ")}`);
  }
};

const expectRoute = async (page, description, pattern) => {
  try {
    await page.waitForURL(pattern, { timeout: 30_000 });
    console.log(`ok: ${description}`);
  } catch {
    failures.push(description);
    console.error(`FAIL: ${description} (url: ${page.url()})`);
  }
};

// A fresh server opens on first-run setup: agents, then projects. Choosing the "start without"
// options is the way past each screen that a person takes; the shell checks run only after them.
const firstRunChoices = ["Start without an agent", "Start without a project"];
const skipFirstRunSetup = async (page) => {
  for (const label of firstRunChoices) {
    const option = page.getByText(label, { exact: true }).first();
    const appeared = await option.waitFor({ state: "visible", timeout: 15_000 }).then(() => true, () => false);
    if (appeared) {
      await option.click();
      console.log(`ok: chose "${label}" on first run`);
    }
  }
};

// App rail entries are icon buttons named by aria-label; the sidebar lists the same entries as text.
// Either one counts as the entry being there.
const navEntry = (page, name) =>
  page.getByLabel(name, { exact: true }).or(page.getByText(name, { exact: true }));

const browser = await chromium.launch();
try {
  const page = await browser.newPage();
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => consoleErrors.push(String(error)));

  if (pairingUrl) {
    await page.goto(pairingUrl, { waitUntil: "load", timeout: 60_000 });
    await page.waitForTimeout(3_000);
  }
  await page.goto(baseUrl, { waitUntil: "load", timeout: 60_000 });
  await skipFirstRunSetup(page);
  await expectVisible(page, "app loads and shows the app rail Dashboard entry", navEntry(page, "Dashboard"));
  await expectVisible(page, "sidebar renders the Threads entry", navEntry(page, "Threads"));

  await page.goto(new URL("/dashboard", baseUrl).toString(), { waitUntil: "load", timeout: 60_000 });
  await expectRoute(page, "Dashboard route opens", /\/dashboard/);

  await page.goto(baseUrl, { waitUntil: "load", timeout: 60_000 });
  await skipFirstRunSetup(page);
  await navEntry(page, "Settings").first().click();
  await expectRoute(page, "Settings route opens after the rail click", /\/settings/);
} finally {
  await browser.close();
}

if (consoleErrors.length > 0) {
  failures.push("no console errors");
  console.error(`FAIL: ${consoleErrors.length} console error(s):`);
  for (const text of consoleErrors) console.error(`  ${text}`);
} else {
  console.log("ok: no console errors");
}

if (failures.length > 0) {
  console.error(`smoke: ${failures.length} failure(s)`);
  process.exit(1);
}
console.log("smoke: PASS");
