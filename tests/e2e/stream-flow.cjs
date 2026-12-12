const assert = require("node:assert/strict");

const playwrightPath = process.env.PLAYWRIGHT_PACKAGE_PATH || "playwright";
const { chromium } = require(playwrightPath);
const baseUrl = (process.env.KOTACET_BASE_URL || "http://localhost:8080").replace(/\/+$/, "");
const nonce = Date.now().toString(36);
const slug = "e2e-" + nonce;
const displayName = "E2E stream " + nonce;
const viewerMarker = "Realtime playback marker " + nonce;
const email = "kotacet-e2e-" + nonce + "@example.test";
const password = "Kotacet-e2e-2026!";

async function waitFor(locator, description, timeout = 15_000) {
  try {
    await locator.waitFor({ state: "visible", timeout });
  } catch {
    throw new Error("Timed out waiting for " + description + ".");
  }
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext();
  const studio = await context.newPage();
  const browserErrors = [];
  const failedApiResponses = [];

  studio.on("pageerror", (error) => browserErrors.push(error.message));
  studio.on("response", async (response) => {
    if (response.url().includes("/api/") && response.status() >= 400) {
      failedApiResponses.push({
        status: response.status(),
        url: response.url(),
        body: await response.text().catch(() => ""),
      });
    }
  });

  let overlay = null;
  let viewer = null;

  try {
    await studio.goto(baseUrl + "/", { waitUntil: "domcontentloaded" });
    await waitFor(studio.locator("form.auth-form"), "the sign-up form");

    await studio.locator("form.auth-form").getByLabel("Display name").fill("Kotacet E2E");
    await studio.locator("form.auth-form").getByLabel("Email address").fill(email);
    await studio.locator("form.auth-form").getByLabel("Password").fill(password);
    await studio.locator("form.auth-form").getByRole("button", { name: "Create account" }).click();

    await waitFor(studio.getByRole("button", { name: "Queue", exact: true }), "the signed-in Studio navigation", 25_000);

    const createForm = studio.locator(".create-channel form");
    await createForm.getByLabel("Channel name").fill(displayName);
    await createForm.getByLabel("Public URL slug").fill(slug);
    await createForm.getByRole("button", { name: /Create channel/ }).click();

    await waitFor(studio.getByRole("heading", { name: displayName }), "the newly created channel");
    await studio.getByRole("button", { name: "Queue", exact: true }).click();
    await waitFor(studio.getByText("The queue is clear"), "the empty queue");

    overlay = await context.newPage();
    overlay.on("pageerror", (error) => browserErrors.push(error.message));
    await overlay.goto(baseUrl + "/overlay/" + slug, { waitUntil: "domcontentloaded" });
    await waitFor(overlay.getByText("Waiting for the next viewer submission."), "the idle overlay");

    viewer = await context.newPage();
    viewer.on("pageerror", (error) => browserErrors.push(error.message));
    await viewer.goto(baseUrl + "/share/" + slug, { waitUntil: "domcontentloaded" });
    await waitFor(viewer.locator(".share-form"), "the public viewer form");

    await viewer.getByLabel("Your name").fill("Browser E2E viewer");
    await viewer.locator(".share-form textarea").fill(viewerMarker);
    await viewer.locator(".share-form input[type=url]").fill("https://example.com/kotacet-e2e.png");
    await viewer.getByRole("button", { name: /Send to stream/ }).click();
    await waitFor(viewer.getByRole("status"), "the viewer submission confirmation");

    const submissionCard = studio.locator(".submission-card").filter({ hasText: viewerMarker });
    await waitFor(submissionCard, "the live queue notification", 15_000);
    await submissionCard.getByRole("button", { name: "Set playing" }).click();

    await waitFor(overlay.getByText(viewerMarker, { exact: true }), "the overlay realtime playback update", 15_000);
    await waitFor(submissionCard.getByText("playing"), "the Studio playing state");

    await submissionCard.getByRole("button", { name: "Mark done" }).click();
    await submissionCard.waitFor({ state: "detached", timeout: 15_000 });
    await waitFor(overlay.getByText("Waiting for the next viewer submission."), "the completed playback clearing from the overlay", 15_000);

    assert.deepEqual(browserErrors, [], "the browser should not report uncaught page errors");
    console.log("Browser E2E passed: signup → channel → viewer submission → realtime queue → overlay playback → completion.");
  } catch (error) {
    const screenshotPage = viewer || overlay || studio;
    const pageState = await screenshotPage.evaluate(() => ({
      url: window.location.href,
      title: document.title,
      bodyText: document.body.innerText.slice(0, 4000),
    })).catch(() => null);
    console.error("Browser E2E diagnostics:", JSON.stringify({
      pageState,
      browserErrors,
      failedApiResponses,
    }, null, 2));
    await screenshotPage.screenshot({ path: "kotacet-browser-e2e-failure.png", fullPage: true }).catch(() => {});
    throw error;
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
