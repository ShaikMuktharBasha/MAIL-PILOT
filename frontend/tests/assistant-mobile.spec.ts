import { expect, test } from "@playwright/test";

test.use({ hasTouch: true, isMobile: true, viewport: { width: 320, height: 640 } });

test("keeps the chat composer and send button above the mobile keyboard", async ({ page }) => {
  const registration = await page.request.post("/api/auth/register", {
    data: { name: "Mobile Chat Test", email: "mobile-chat@example.com", password: "test-password-for-mailpilot" },
  });
  expect(registration.status()).toBe(201);
  await page.route("**/api/settings", (route) => route.fulfill({
    json: { preferences: { ai_provider: "groq" }, providers: { groq: true }, sandbox: true },
  }));
  await page.goto("/workspace/email");
  await page.getByRole("button", { name: "Open AI Assistant", exact: true }).tap();
  const popup = page.getByRole("dialog", { name: "AI Assistant" });
  const composer = popup.getByRole("textbox", { name: "Message MailPilot" });
  const send = popup.getByRole("button", { name: "Send message" });
  await expect(composer).toBeVisible();
  await expect(composer).toHaveCSS("font-size", "16px");
  await expect(popup.getByRole("combobox", { name: "Provider", exact: true })).toHaveValue("groq");

  await composer.tap();
  for (const visible of [{ height: 320, top: 0 }, { height: 205, top: 54 }]) {
    // Headless browsers have no system keyboard. Model a resized and panned visual viewport.
    await page.evaluate(({ height, top }) => {
      const viewport = window.visualViewport!;
      Object.defineProperties(viewport, {
        height: { configurable: true, value: height },
        offsetTop: { configurable: true, value: top },
      });
      viewport.dispatchEvent(new Event("resize"));
      viewport.dispatchEvent(new Event("scroll"));
    }, visible);

    await expect.poll(async () => {
      const [panel, input, button] = await Promise.all([popup.boundingBox(), composer.boundingBox(), send.boundingBox()]);
      return [panel, input, button].every((box) => box && box.x >= 0 && box.x + box.width <= 320
        && box.y >= visible.top && box.y + box.height <= visible.top + visible.height);
    }).toBe(true);
    await expect(composer).toBeFocused();
  }

  await composer.pressSequentially("Can you draft a follow-up?");
  await expect(composer).toHaveValue("Can you draft a follow-up?");
  await expect(send).toBeEnabled();
  await popup.getByRole("button", { name: "Minimize assistant", exact: true }).tap();
  await expect(popup).toBeHidden();
  await expect(page.getByRole("button", { name: "Open AI Assistant", exact: true })).toBeFocused();
});
