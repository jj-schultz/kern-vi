import { chromium } from "playwright-core";
import { article, plan } from "./browser";
const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  viewport: { width: 1440, height: 960 },
  colorScheme: "light",
});
page.on("pageerror", console.error);
page.on("console", (e) => {
  if (e.type() === "error") console.log(e.text());
});
await page.addInitScript(
  (docs) => {
    if (window !== window.top) return;
    for (const [name, text] of Object.entries(docs))
      localStorage.setItem("md:" + name, text);
    localStorage.setItem("last:Notebook", "Article.md");
  },
  { "Article.md": article, "Plan.md": plan },
);
await page.goto(process.env["KERN_URL"] || "http://localhost:1420/");
await page.waitForSelector("article h1");
await page.evaluate(() => document.fonts.ready);
await page.waitForTimeout(650);
async function shot(name: string) {
  await page.screenshot({ path: "/tmp/kern-" + name + ".png" });
}
await page.waitForSelector("figure code span[style]");
await shot("light");
await page.setViewportSize({ width: 1200, height: 800 });
await shot("narrow");
await page.keyboard.press("Meta+Shift+d");
await page
  .getByText("Plan.md", { exact: true })
  .first()
  .click({ timeout: 2500 });
await shot("plan");
await page.keyboard.press("Meta+e");
await page.keyboard.press("Meta+e");
await shot("split");
await browser.close();
