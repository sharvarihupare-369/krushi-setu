import { expect, test } from "@playwright/test";

test("admin can add a location from configuration", async ({ page }) => {
  const locations: {
    id: number;
    district: string;
    taluka: string;
    intake_enabled: boolean;
    version: number;
  }[] = [];
  await page.route("**/api/v1/**", async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname.endsWith("/admin/locations")) {
      const body = route.request().postDataJSON();
      locations.push({
        id: 1,
        district: body.district,
        taluka: body.taluka,
        intake_enabled: true,
        version: 1,
      });
      return route.fulfill({ status: 201, json: { id: 1 } });
    }
    return route.fulfill({
      json: url.pathname.endsWith("/admin/configuration")
        ? { locations, schemes: [], stages: [] }
        : url.pathname.endsWith("/auth/me")
          ? { id: 1, name: "Demo Administrator", role: "admin", language: "en" }
          : {},
    });
  });
  await page.goto("/?view=configuration");
  await page.getByLabel("District", { exact: true }).fill("Demo District");
  await page.getByLabel("Taluka", { exact: true }).fill("Demo Taluka");
  await page.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByText("Demo District · Demo Taluka")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Publish new version" }),
  ).toBeVisible();
});

test("taluka officer can open an application created through intake", async ({
  page,
}) => {
  const stage = "DOCUMENT_VERIFICATION";
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/applications") && route.request().method() === "POST") {
      expect(route.request().postDataJSON()).toMatchObject({
        name: "Synthetic Applicant",
        rule: "demo-version",
      });
      return route.fulfill({ status: 201, json: { id: "KS-DEMO-UI" } });
    }
    return route.fulfill({
      json: path.endsWith("/auth/me")
        ? { id: 2, name: "Demo Officer", role: "taluka", language: "en" }
        : path.endsWith("/summary")
          ? { stages: [stage], stats: {}, counts: {}, queue: [], recent: [] }
          : path.endsWith("/intake/schemes")
            ? [{ scheme: "Demo Scheme", version: "demo-version" }]
            : path.endsWith("/KS-DEMO-UI")
              ? {
                  id: "KS-DEMO-UI",
                  name: "Synthetic Applicant",
                  status: stage,
                  owner: "taluka",
                  config: { docs: [], questions: [] },
                  created: "2026-12-01",
                  days: 0,
                  actions: [],
                  history: [],
                  photos: [],
                }
              : {},
    });
  });
  await page.goto("/?view=newApplication");
  await page.getByLabel("Applicant").fill("Synthetic Applicant");
  await page.getByLabel("Village").fill("Demo Village");
  await page.locator("input[name=crop]").fill("Demo Crop");
  await page.locator("input[name=survey]").fill("DEMO1");
  await page.locator("select[name=rule]").selectOption("demo-version");
  for (const [key, value] of [
    ["land", "2"],
    ["area", "1"],
    ["cost", "10000"],
  ]) {
    await page.locator("input[name=" + key + "]").fill(value);
  }
  await page
    .getByRole("main")
    .getByRole("button", { name: "New application" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Synthetic Applicant" }),
  ).toBeVisible();
});
