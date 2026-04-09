import { expect, test } from "@playwright/test";

import { installDefaultApiMocks } from "./fixtures/mock-api";

test.describe("Database tab (mock API)", () => {
  test("loads accounts table and range from GET /api/accounts", async ({
    page,
  }) => {
    await installDefaultApiMocks(page);
    await page.goto("/demo/database");

    await expect(
      page.getByRole("heading", { name: "Database", level: 1 }),
    ).toBeVisible();

    await expect(page.getByRole("cell", { name: "Mock Account One" })).toBeVisible();
    await expect(page.getByText("1–1 of 1")).toBeVisible();
  });

  test("pagination meta: Next disabled on single page", async ({ page }) => {
    await installDefaultApiMocks(page);
    await page.goto("/demo/database");

    const pager = page.getByRole("navigation", { name: "Pagination" });
    await expect(pager.getByRole("button", { name: "Next" })).toBeDisabled();
    await expect(pager.getByRole("button", { name: "Previous" })).toBeDisabled();
  });
});
