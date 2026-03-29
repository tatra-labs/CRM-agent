import { expect, test } from "@playwright/test";

import { installDefaultApiMocks } from "./fixtures/mock-api";

test.describe("Demo shell", () => {
  test("/demo redirects to database", async ({ page }) => {
    await installDefaultApiMocks(page);
    await page.goto("/demo");
    await expect(page).toHaveURL(/\/demo\/database$/);
    await expect(
      page.getByRole("heading", { name: "Database", level: 1 }),
    ).toBeVisible();
  });
});
