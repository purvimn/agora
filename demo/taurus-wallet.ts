// Drives the TAURUS Vault extension for recordings: a fresh Chromium profile with the extension
// loaded and a wallet imported from a seed file, plus approve() for its confirmation popup.
//   TAURUS_EXT=<unpacked extension dir>  TAURUS_SEED_FILE=<file with the 12 words> (default ~/.tachi-evm-phrase)
//   CHROMIUM_PATH=<Chromium binary> if Playwright's own isn't installed (branded Chrome ignores --load-extension)
// Headless Chrome never shows the extension's popup window, so approve() opens popup.html in a tab;
// the popup shows the oldest pending request.
import { readFileSync, mkdtempSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright-core";

const PASSWORD = "demo-recording-only";

export interface Wallet {
  ctx: BrowserContext;
  popupUrl: string;
  /** One tab reused for every approval: opening/closing tabs disturbs the recorded tab's frames. */
  pop?: Page;
}

export async function launchWithWallet(network: string, viewport = { width: 1440, height: 900 }): Promise<Wallet> {
  const ext = process.env.TAURUS_EXT;
  if (!ext) throw new Error("Set TAURUS_EXT to the unpacked TAURUS Vault extension directory");
  const seed = readFileSync(process.env.TAURUS_SEED_FILE || path.join(homedir(), ".tachi-evm-phrase"), "utf8").trim();
  const ctx = await chromium.launchPersistentContext(mkdtempSync(path.join(tmpdir(), "tachi-wallet-")), {
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || chromium.executablePath(),
    viewport,
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent("serviceworker"));
  const popupUrl = `chrome-extension://${new URL(sw.url()).host}/popup.html`;

  const p = await ctx.newPage();
  await p.goto(popupUrl);
  await p.getByText("Import a wallet").click();
  await p.locator("textarea").fill(seed);
  await p.locator("select").selectOption({ label: network === "regtest" ? "Regtest" : "Signet" });
  await p.getByRole("button", { name: "Continue" }).click();
  const pw = p.locator("input[type=password]");
  await pw.nth(0).fill(PASSWORD);
  await pw.nth(1).fill(PASSWORD);
  await p.getByRole("button", { name: "Create Password" }).click();
  await p.getByText("Wallet Is Ready!").waitFor({ timeout: 60_000 });
  await p.close();
  return { ctx, popupUrl };
}

/**
 * Opens the popup and confirms what's pending, including requests queued behind it (a transfer has
 * two Confirm screens). Returns quietly if nothing is pending.
 * `onScreen` is called on each screen before confirming, e.g. to record it.
 */
export async function approve(w: Wallet, onScreen?: (pop: Page) => Promise<unknown>) {
  w.pop ??= await w.ctx.newPage();
  const pop = w.pop;
  await pop.goto(w.popupUrl);
  const unlock = pop.getByRole("button", { name: "Unlock" });
  const confirm = pop.getByRole("button", { name: "Confirm" });
  if (!(await unlock.or(confirm).first().waitFor({ timeout: 15_000 }).then(() => true, () => false))) {
    return; // nothing pending
  }
  if (await unlock.isVisible()) {
    await pop.locator("input[type=password]").fill(PASSWORD);
    await unlock.click();
  }
  for (let step = 0; step < 3; step++) {
    if (!(await confirm.waitFor({ timeout: 8_000 }).then(() => true, () => false))) break;
    const before = await pop.locator("body").innerText();
    await onScreen?.(pop);
    await confirm.click();
    // Wait for this screen to go (next screen, or the popup closing itself).
    for (let i = 0; i < 60 && !pop.isClosed(); i++) {
      if ((await pop.locator("body").innerText().catch(() => "")) !== before) break;
      await new Promise((r) => setTimeout(r, 500));
    }
    if (pop.isClosed()) {
      w.pop = undefined;
      return;
    }
  }
  await pop.goto("about:blank").catch(() => {});
}
