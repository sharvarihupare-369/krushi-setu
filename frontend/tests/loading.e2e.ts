import { expect, test } from "@playwright/test";

test("applications show a loader while data is pending", async ({ page }) => {
  let sendSummary = () => {};
  const summaryPending = new Promise<void>((resolve) => {
    sendSummary = resolve;
  });
  let sendApplications = () => {};
  const applicationsPending = new Promise<void>((resolve) => {
    sendApplications = resolve;
  });

  await page.addInitScript(() => localStorage.setItem("lang", "en"));
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/me")) {
      return route.fulfill({
        json: { id: 1, name: "Demo Officer", role: "taluka", language: "en" },
      });
    }
    if (path.endsWith("/summary")) {
      await summaryPending;
      return route.fulfill({
        json: {
          stages: [],
          villages: [],
          staff: [],
          stats: {},
          queue: [],
          recent: [],
          counts: {},
        },
      });
    }
    if (path.endsWith("/applications")) {
      await applicationsPending;
      return route.fulfill({ json: { rows: [], page: 1, total: 0 } });
    }
    return route.fulfill({ json: {} });
  });

  await page.goto("/?view=list");
  const loader = page.getByRole("status", { name: "Loading…" });
  const apiLoader = page.getByRole("progressbar", { name: "Loading…" });
  await expect(page.locator("header")).toContainText("Demo Officer");
  await expect(loader).toBeVisible();
  await expect(apiLoader).toBeVisible();
  sendSummary();
  await expect(
    page.getByRole("heading", { name: "Applications · 0" }),
  ).toBeVisible();
  await expect(loader).toBeVisible();
  await expect(apiLoader).toBeVisible();
  sendApplications();
  await expect(page.getByText("No records found")).toBeVisible();
  await expect(loader).toHaveCount(0);
  await expect(apiLoader).toHaveCount(0);
});
