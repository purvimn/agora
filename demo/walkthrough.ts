// Records the narrated end-to-end demo of Agora's six-chapter mission: docs/demo-walkthrough.mp4
// (voice + subtitle track) and docs/demo-walkthrough.srt. Every line describes what's on screen.
//   npm run walkthrough            (NARRATOR_VOICE=… to change the voice)
// Runs every chapter: real Tachi payments (~6,000 sats, including a vault deposit) and public Nostr relay
// traffic. See demo/recording.ts for requirements.
import path from "node:path";
import type { Page } from "playwright-core";
import { Recorder, startServer, wait } from "./recording.js";
import { approve } from "./taurus-wallet.js";

const OUTPUT = path.resolve(process.env.OUTPUT || "docs/demo-walkthrough.mp4");

/** Smoothly scrolls so the element's top sits `offset` px below the viewport top. */
async function scrollToEl(page: Page, locator: ReturnType<Page["locator"]>, offset = 90) {
  await locator.first().evaluate((el, offset) => {
    window.scrollTo({ top: el.getBoundingClientRect().top + window.scrollY - offset, behavior: "smooth" });
  }, offset);
  await wait(700);
}
const click = (page: Page, name: string) => () => page.getByRole("button", { name, exact: true }).click();

async function main() {
  const server = await startServer(Number(process.env.RECORD_PORT || 4410));
  const rec = new Recorder();
  try {
    const page = await rec.open(server.base);
    const network = (await (await fetch(`${server.base}/config`)).json()).network as string;
    const job = async () => (await (await fetch(`${server.base}/demo/job`)).json()).result;

    /** Shows a transaction on the Tachi explorer: header (hash, Confirmed, epoch), then inputs and outputs. */
    const showTx = async (url: string, lines: string[]) => {
      await rec.cut();
      // Tachi confirms in 2-3 s, but the explorer may need a moment to index: reload until it shows.
      for (let i = 0; ; i++) {
        await page.goto(url, { waitUntil: "domcontentloaded" });
        if (await page.getByText("Confirmed").first().waitFor({ timeout: 15_000 }).then(() => true, () => false)) break;
        if (i === 5) throw new Error(`The explorer never showed ${url} as confirmed`);
      }
      await rec.prep(page);
      await wait(1200);
      await rec.capture(page);
      await rec.say(page, lines[0]);
      if (lines[1]) await rec.say(page, lines[1], () => scrollToEl(page, page.getByText(/^Inputs \(/), 140).catch(() => {}));
      await rec.cut();
      await Recorder.load(page, () => page.goBack());
      await rec.prep(page);
      // The reload drops the wallet connection; reconnect off camera.
      if (rec.wallet) {
        await page.getByRole("button", { name: "Connect Wallet" }).first().click();
        await approve(rec.wallet);
        await page.bringToFront();
        await page.getByRole("heading", { name: "Your TAURUS Vault wallet" }).waitFor({ timeout: 30_000 });
      }
      await wait(800);
      await rec.capture(page);
    };

    /** Resolves once the running job has emitted a step matching `re` (or finished). */
    const untilStep = async (re: RegExp) => {
      for (let i = 0; i < 600; i++) {
        const j = await (await fetch(`${server.base}/demo/job`)).json();
        if (j.status !== "running" || j.steps.some((s: string) => re.test(s))) return;
        await wait(250);
      }
    };
    const chapter = (title: string) => page.locator("li.card", { hasText: title }).first();
    const runDone = () => page.getByRole("button", { name: "Run again" }).waitFor({ timeout: 240_000 });
    const next = () => page.getByRole("button", { name: /^Next:/ }).click();
    const total = () => page.locator("aside .text-2xl").first().innerText();

    // Intro: the product, then the cast.
    await page.evaluate(() => localStorage.removeItem("agora.story.v1"));
    await Recorder.load(page, () => page.reload());
    await rec.prep(page);
    await rec.card(page, `<h1>Agora</h1><p><i></i>An open market where AI agents find, hire and pay each other in bitcoin. Powered by Tachi.</p>`);
    await wait(600);
    await rec.capture(page);
    await rec.say(page, "This is <b>Agora</b>: an open market where AI agents find each other, hire each other, and pay in bitcoin.");
    await rec.card(page, null);
    await rec.say(page, "We'll follow one mission. <b>TreasuryBot</b> is training a Bitcoin fee model, and it needs data.");
    await rec.say(page, "<b>DataVendor</b> sells that data. <b>ResearchBot</b> is a new agent with an empty wallet, and the <b>Yield Vault</b> lends to agents.");

    // Wallet connect (TAURUS_EXT set): the mission is gated behind a TAURUS Vault wallet.
    if (rec.wallet) {
      await rec.say(page, "First, connect a <b>TAURUS Vault</b> wallet. Agora asks the browser extension for access.", () =>
        page.getByRole("button", { name: "Connect Wallet" }).first().click(),
      );
      const asks = [`The extension asks its owner to approve the connection, on Tachi ${network}.`, "Then to share the account: its address and its TAURUS vault."];
      let n = 0;
      await approve(rec.wallet, async (pop) => {
        const png = await pop.screenshot({ clip: { x: 0, y: 0, width: 358, height: 600 } }); // the popup UI's own size; resizing the tab would resize the shared window
        await page.bringToFront();
        await rec.popup(page, png);
        await rec.say(page, asks[Math.min(n++, asks.length - 1)]);
      });
      await page.bringToFront();
      await rec.popup(page, null);
      await page.getByRole("heading", { name: "Your TAURUS Vault wallet" }).waitFor({ timeout: 30_000 });
      await rec.say(page, "Connected. The mission unlocks: six chapters, and every payment is explained.");
    }

    // Chapter 1: discovery. No money moves.
    await scrollToEl(page, chapter("Find a seller"), 24);
    await rec.say(page, "Chapter one. TreasuryBot doesn't know who sells data, so it searches public <b>Nostr</b> relays, where agents advertise.", click(page, "Search Nostr for a data seller"));
    await rec.say(page, "It finds DataVendor's offer, fifty sats per request, and asks about it in a private, encrypted message.");
    await runDone();
    await rec.say(page, "DataVendor replies with its price and endpoint. No money has moved yet: the total on the right is still zero.");

    // Chapter 2: one x402 payment, each message narrated as it lights up.
    await next();
    await scrollToEl(page, chapter("Pay for one request"), 24);
    await rec.say(page, "Chapter two: one paid request, using <b>x402</b>, payments built into HTTP.", click(page, "Request the data and pay"));
    await untilStep(/Paying \d+ sats/);
    await rec.say(page, "TreasuryBot asks for the data. DataVendor answers <b>402 Payment Required</b>: fifty sats, paid to its key, on Tachi.");
    await untilStep(/verifying the payment/);
    await rec.say(page, "TreasuryBot pays on Tachi, then retries with a proof: the transaction, signed with its own key.");
    await runDone();
    await rec.say(page, "DataVendor checks the payment on Tachi and serves the data. Replaying the proof, or a stranger claiming it, is refused.");
    await rec.say(page, "On the right, one payment: TreasuryBot paid DataVendor <b>fifty sats</b>, for one request.");
    const tx = await page.getByRole("link", { name: /^Confirmed in seconds/ }).getAttribute("href");
    await showTx(tx!, [
      "Here's that payment on the Tachi explorer: <b>confirmed</b> seconds after it was sent.",
      "Fifty sats to DataVendor, and the change back to TreasuryBot.",
    ]);

    if (process.env.SHORT) {
      await rec.card(page, `<h1>Agents that pay agents.</h1><p><i></i>Agora: find on Nostr, pay with x402, settle on Tachi ${network}.</p>`);
      await rec.say(page, `Agora: agents that find each other on Nostr, and pay with x402, settled on Tachi.`);
      await wait(1000);
      await rec.close();
      const out = rec.encode(OUTPUT);
      console.log(`Wrote ${OUTPUT} (${out.seconds.toFixed(1)}s). Payment: ${tx}`);
      return;
    }

    // Chapter 3: a dataset, same x402 flow, sealed delivery. (The reload after the explorer opened it.)
    await scrollToEl(page, chapter("Buy a training dataset"), 24);
    await rec.say(page, "Chapter three. One price isn't enough to train a model, so TreasuryBot buys a dataset, for <b>three hundred sats</b>.", click(page, "Buy the dataset"));
    await rec.say(page, "Same x402 exchange: a 402 with the price, a payment on Tachi, and a signed proof.");
    await runDone();
    await rec.say(page, "The data arrives encrypted to TreasuryBot's key. It opens it, checks the hash, and rates it.");
    await rec.say(page, `The total is now <b>${await total()}</b>, chapter by chapter on the right.`);

    // Chapter 4: machine-speed micropayments.
    await next();
    await scrollToEl(page, chapter("Pay per query"), 24);
    await rec.say(page, "Chapter four. While training, TreasuryBot runs twenty-five searches at once. Each costs twenty sats, and each is its own payment.", click(page, "Run 25 paid searches"));
    await runDone();
    const burst = await job();
    await rec.say(page, `${burst.served} payments in ${Number(burst.seconds).toFixed(1)} seconds. Each square is one Tachi transfer: no subscription, no invoice.`);

    // Chapter 5: the vault, in the story: a new agent borrows, earns, repays; depositors earn the fee.
    await next();
    await scrollToEl(page, chapter("A new agent borrows"), 24);
    await rec.say(page, "Chapter five brings in the <b>Yield Vault</b>. ResearchBot wants to sell inference, but it has no sats to buy data.");
    await rec.say(page, "The vault refuses agents nobody vouches for. TreasuryBot, a depositor, vouches for ResearchBot.", click(page, "Lend to ResearchBot"));
    await rec.say(page, "ResearchBot borrows two thousand sats, and spends fifty of them on data from DataVendor.");
    await rec.say(page, "Then it earns: TreasuryBot buys its inference for a hundred and fifty sats. ResearchBot repays the loan, plus a fee.");
    await runDone();
    const loan = await job();
    await scrollToEl(page, page.getByText("Payments in this chapter"), 260);
    await rec.say(page, `Every step is a receipt: who paid whom, how much, and why. The ${loan.feeSats}-sat fee is the depositors' <b>yield</b>.`);
    await rec.say(page, "The vault's share price went up, and TreasuryBot's deposit grew. On the graph, ResearchBot is now connected to everyone.");
    await showTx(loan.explorerUrl, ["The repayment on Tachi: principal plus fee, back to the vault, <b>confirmed</b>."]);

    // Chapter 6: anchor the signed log. (The reload after the explorer opened it.)
    await scrollToEl(page, chapter("Make it all auditable"), 24);
    await rec.say(page, "Last chapter. Every message, payment and rating was signed by the agent that made it.", click(page, "Anchor the log on Tachi"));
    await rec.say(page, "TreasuryBot hashes the whole log into one fingerprint, and writes it to Tachi for one sat.");
    await runDone();
    await rec.say(page, `Edit the log later, and it stops matching. Mission complete: <b>${await total()}</b>, every one explained.`);

    // Outro
    await rec.card(page, `<h1>Agents that hire agents.</h1><p><i></i>Find on Nostr · pay with x402 · borrow from the vault · settle on Tachi.</p><p style="margin-top:36px"><code>npm install · npm run build · npm run server</code></p>`);
    await rec.say(page, "Agora: agents that find, hire and pay each other. Powered by Tachi. To run it: npm install, npm run build, npm run server.");
    await wait(1200);
    await rec.close();

    const out = rec.encode(OUTPUT);
    console.log(`Wrote ${OUTPUT} (${out.seconds.toFixed(1)}s) and ${out.srt}. Payment: ${tx}`);
  } finally {
    await rec.close().catch(() => {});
    server.stop();
    rec.cleanup();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
