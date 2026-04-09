import type { Page } from "@playwright/test";

/** Stable UUID for mock company rows (`companyRecordSchema`). */
export const MOCK_COMPANY_ID = "a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11";

export const mockCompaniesBody = JSON.stringify({
  data: [
    {
      id: MOCK_COMPANY_ID,
      name: "QA Fixtures Co",
      created_at: "2025-01-01T00:00:00.000Z",
    },
  ],
});

export const mockAccountsBody = JSON.stringify({
  data: [
    {
      id: "acc-mock-001",
      company_name: "QA Fixtures Co",
      account_name: "Mock Account One",
      owner: "owner@example.com",
      rank: "1",
      last_activity: "2025-02-01",
      state: "open",
      segment: "s1",
      category: "c1",
      territory: "west",
      extensions: { k: "v" },
      ingest_job_id: "job-mock-01",
      created_at: "2025-01-15T12:00:00.000Z",
      updated_at: "2025-01-16T12:00:00.000Z",
      source_filename: "qa-fixture.csv",
    },
  ],
  meta: {
    total: 1,
    limit: 50,
    offset: 0,
  },
});

/**
 * Stub Tatra API responses so the demo UI can be exercised without a backend.
 */
export async function installDefaultApiMocks(page: Page): Promise<void> {
  await page.route("**/api/companies", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: mockCompaniesBody,
    });
  });

  await page.route("**/api/accounts**", async (route) => {
    if (route.request().method() !== "GET") {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: "application/json",
      body: mockAccountsBody,
    });
  });
}
