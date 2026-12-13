import { expect, test } from "@playwright/test";

test("registers, imports recruiters, uploads a resume, and queues a reviewed sandbox campaign", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Everyday email. Recruiter outreach.", level: 1 })).toBeVisible();
  const preview = page.getByRole("figure", { name: "Example outreach workspace" });
  const followUp = preview.getByText("Next follow-up", { exact: true });
  for (const width of [320, 390, 768, 960, 1024, 1440]) {
    await page.setViewportSize({ width, height: 960 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
    const outreach = await preview.getByRole("list").boundingBox();
    const reminder = await followUp.boundingBox();
    expect(outreach).not.toBeNull();
    expect(reminder).not.toBeNull();
    expect(reminder!.y).toBeGreaterThanOrEqual(outreach!.y + outreach!.height);
  }
  const hero = page.getByRole("region", { name: "Everyday email. Recruiter outreach." });
  for (const [width, height] of [[1280, 650], [1536, 596], [1536, 694], [1440, 960]]) {
    await page.setViewportSize({ width, height });
    const heroBottom = await hero.evaluate((element) => element.getBoundingClientRect().bottom);
    expect(heroBottom).toBeCloseTo(height, 0);
    await expect(preview).toBeInViewport({ ratio: 1 });
    await expect(page.getByRole("link", { name: "Create your workspace" })).toBeInViewport({ ratio: 1 });
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  const navigation = await page.getByRole("navigation", { name: "Main navigation" }).boundingBox();
  expect(navigation).not.toBeNull();
  expect(navigation!.x + navigation!.width / 2).toBeCloseTo(720, 0);
  await page.getByRole("navigation", { name: "Main navigation" }).getByRole("link", { name: "Workspaces" }).click();
  await expect(page).toHaveURL(/#workspaces$/);
  const workspaceOptions = page.getByRole("region", { name: "Choose your workspace" });
  await expect(workspaceOptions.getByRole("heading", { name: "Everyday Email" })).toBeVisible();
  await expect(workspaceOptions.getByRole("heading", { name: "Recruiter Outreach" })).toBeVisible();
  await workspaceOptions.getByRole("link", { name: "See outreach tools" }).click();
  await expect(page).toHaveURL(/#features$/);
  await page.getByRole("link", { name: "Take the product tour" }).click();
  await expect(page).toHaveURL(/#product-tour$/);
  const tour = page.getByRole("region", { name: "Explore the workspace." });
  await expect(tour.getByRole("table", { name: "Example inbox" })).toBeVisible();
  await expect(tour.getByText("Weekly project update")).toBeVisible();
  await tour.getByRole("radio", { name: "Inbox" }).focus();
  await page.keyboard.press("ArrowRight");
  await expect(tour.getByRole("radio", { name: "Campaigns" })).toBeChecked();
  await expect(tour.getByRole("table", { name: "Example campaigns" })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 640 });
  await tour.getByText("Follow-ups", { exact: true }).click();
  await expect(tour.getByRole("table", { name: "Example follow-ups" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Welcome back", level: 1 })).toBeVisible();
  await page.setViewportSize({ width: 320, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByRole("link", { name: "Forgot password?" }).click();
  await expect(page.getByRole("heading", { name: "Reset your password", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "MailPilot home" }).click();
  await page.getByRole("link", { name: "Create your workspace" }).click();
  await expect(page.getByRole("heading", { name: "Create your workspace", level: 1 })).toBeVisible();
  for (const [width, height] of [[320, 640], [390, 844], [768, 1024], [1024, 720], [1366, 768]]) {
    await page.setViewportSize({ width, height });
    expect(await page.evaluate(() => {
      const { scrollHeight, scrollWidth } = document.documentElement;
      return scrollHeight <= window.innerHeight && scrollWidth <= window.innerWidth;
    })).toBeTruthy();
    await expect(page.getByRole("link", { name: /Already have an account/ })).toBeInViewport();
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await page.getByLabel("Full name").fill("Taylor Candidate");
  await page.getByLabel("Email address").fill("candidate@example.com");
  await page.getByLabel("Password", { exact: true }).fill("an-example-password");
  await page.getByRole("button", { name: "Create your workspace" }).click();
  await expect(page).toHaveURL(/workspace\/onboarding/);
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Toggle color theme" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");

  await page.getByRole("button", { name: "Open everyday email" }).click();
  await expect(page.getByRole("heading", { name: "Everyday email", level: 1 })).toBeVisible();
  const sections = page.getByRole("navigation", { name: "Workspace sections" });
  const workspaceNavigation = page.getByRole("navigation", { name: "Workspace navigation" });
  await expect(sections.getByRole("link", { name: "Everyday email" })).toHaveAttribute("aria-current", "true");
  await expect(workspaceNavigation.getByRole("link", { name: "Campaigns", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Compose email" }).click();
  await page.getByLabel("Subject").fill("Weekly project update");
  await page.getByLabel("Message", { exact: true }).fill("Here are the notes for our next team meeting.");
  await page.getByRole("button", { name: "Save draft" }).click();
  await expect(page.getByText("Draft saved.")).toBeVisible();
  await workspaceNavigation.getByRole("link", { name: "Drafts" }).click();
  await expect(page.getByRole("link", { name: "Weekly project update" })).toBeVisible();

  await sections.getByRole("link", { name: "Recruiter outreach" }).click();
  await expect(page.getByRole("heading", { name: "Outreach Dashboard", level: 1 })).toBeVisible();
  await expect(sections.getByRole("link", { name: "Recruiter outreach" })).toHaveAttribute("aria-current", "true");
  await expect(workspaceNavigation.getByRole("link", { name: "Inbox", exact: true })).toHaveCount(0);
  await page.getByRole("link", { name: "Resume Library" }).click();
  await page.getByLabel("Private PDF or DOCX").setInputFiles({
    name: "resume.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.5\nBrowser test fixture"),
  });
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(page.getByText("Document uploaded.")).toBeVisible();

  await page.getByRole("link", { name: "HR Contacts" }).click();
  await page.getByRole("link", { name: "Import contacts" }).click();
  await page.getByLabel("Spreadsheet").setInputFiles({
    name: "recruiters.csv", mimeType: "text/csv",
    buffer: Buffer.from("name,email,company\nNora,hr@example.com,Acme\nDuplicate,HR@example.com,Acme\nInvalid,not-an-email,Acme"),
  });
  await page.getByRole("button", { name: "Read spreadsheet" }).click();
  await page.getByRole("button", { name: "Validate rows" }).click();
  await expect(page.getByText("1 valid · 2 rejected · 0 saved")).toBeVisible();
  await page.getByRole("button", { name: "Confirm import of 1 contacts" }).click();
  await expect(page.getByText("1 valid · 2 rejected · 1 saved")).toBeVisible();

  await page.getByRole("link", { name: "Create Campaign" }).click();
  await page.getByLabel("Campaign name").fill("Java internship outreach");
  await page.getByLabel("Target role").fill("Java Intern");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel(/Nora · Acme/).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("resume.pdf · v1").check();
  await page.getByRole("button", { name: "Generate individual previews" }).click();
  await expect(page.getByRole("heading", { name: "Individual preview" })).toBeVisible();
  await expect(page.getByLabel("Subject")).toHaveValue("Application for Java Intern at Acme");
  await expect(page.getByRole("button", { name: "Confirm simulation" })).toBeDisabled();
  await page.getByRole("button", { name: "Mark reviewed" }).click();
  await expect(page.getByText("1 of 1 included recipients reviewed")).toBeVisible();
  await page.getByLabel("I approve these 1 individual messages for simulation.").check();
  await page.getByRole("button", { name: "Confirm simulation" }).click();
  await expect(page.getByText("queued", { exact: true })).toBeVisible();

  await page.getByRole("link", { name: "Overview" }).click();
  await expect(page.getByRole("heading", { name: "Overview" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Java internship outreach" })).toBeVisible();

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Open navigation" }).click();
  await expect(page.getByRole("navigation", { name: "Workspace navigation" })).toBeVisible();
  await page.getByRole("link", { name: "Campaigns", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Campaigns" })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBeTruthy();

  for (const [path, title] of [
    ["inbox", "Inbox"], ["compose", "Compose"], ["sent", "Sent"], ["drafts", "Drafts"], ["scheduled", "Scheduled"],
    ["assistant", "AI Assistant"], ["outreach", "Outreach Dashboard"], ["templates", "Email Templates"],
    ["applications", "Application Tracker"], ["followups", "Follow-up Manager"], ["workflows", "Workflow Builder"],
    ["rules", "Automation Rules"], ["history", "Execution History"], ["analytics/email", "Email Analytics"],
    ["analytics/campaigns", "Campaign Analytics"], ["analytics/productivity", "Productivity Reports"],
    ["settings/accounts", "Connected Accounts"], ["settings/ai", "AI Configuration"],
    ["settings/sending", "Sending Preferences"], ["settings/profile", "Profile Settings"], ["settings/security", "Security"],
    ["notifications", "Notifications"],
  ]) {
    await page.goto("/workspace/" + path);
    await expect(page.getByRole("heading", { name: title, exact: true, level: 1 })).toBeVisible();
    await expect(page.getByText("Loading workspace data…")).toHaveCount(0);
    await expect(page.getByRole("alert").filter({ hasText: "The request could not be completed." })).toHaveCount(0);
  }

  await page.getByRole("button", { name: "Account menu" }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel("Email address").fill("candidate@example.com");
  await page.getByLabel("Password", { exact: true }).fill("an-example-password");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace\/email$/);
  await expect(page.getByRole("heading", { name: "Everyday email", level: 1 })).toBeVisible();
  await page.getByRole("button", { name: "Open navigation" }).click();
  await sections.getByRole("link", { name: "Recruiter outreach" }).click();
  await expect(page.getByRole("heading", { name: "Outreach Dashboard", level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: "Java internship outreach" })).toBeVisible();
});
