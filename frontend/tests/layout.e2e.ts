import { expect, test } from "@playwright/test";
const stages = [
  "DOCUMENT_VERIFICATION",
  "PRE_SANCTION_PENDING",
  "AWAITING_INSTALLATION",
  "INVOICE_VERIFICATION",
  "FIELD_INSPECTION_PENDING",
  "FIELD_INSPECTION_IN_PROGRESS",
  "RECOMMENDATION_PENDING",
  "FINAL_REVIEW",
  "APPROVED",
  "REJECTED",
  "RETURNED",
];
test("officers can find tasks and reach case actions on narrow and wide screens", async ({
  page,
}) => {
  const row = {
    id: "KS-TEST",
    name: "Demo applicant",
    village: "Demo village",
    status: stages[2],
    created: "2026-01-01",
    deadline: "2026-02-01",
    days: 3,
    reason: "waiting",
    owner: "taluka",
    actions: ["submit-installation"],
    history: [
      {
        id: 1,
        action: "reassigned",
        actor_name: "System",
        created: "2026-01-02",
        previous: stages[2],
        status: stages[2],
        remarks: "Demo assignment",
        details: { assigned: 9, previous_assigned: 7 },
      },
    ],
    photos: [],
    config: { questions: [], docs: [] },
  };
  const stats = Object.fromEntries(
    ["total", "pending", "urgent", "due", "inspection", ...stages.slice(8)].map(
      (k) => [k, 0],
    ),
  );
  let hasActions = true;
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({
      json: path.endsWith("/me")
        ? { role: "taluka", name: "Demo Officer", id: 1 }
        : path.endsWith("/summary")
          ? {
              stages,
              stats,
              queue: [],
              recent: [],
              counts: {},
              villages: [],
              staff: [],
            }
          : path.endsWith("/applications")
            ? { rows: [row], total: 1, page: 1 }
            : path.endsWith("/KS-TEST")
              ? { ...row, actions: hasActions ? row.actions : [] }
              : {},
    });
  });
  for (const [width, height] of [
    [320, 568],
    [390, 844],
    [820, 960],
    [1440, 900],
  ]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page
      .locator("header select")
      .selectOption(width === 320 || width === 820 ? "mr" : "en");
    await expect(page.locator(".empty-state")).toHaveCount(3);
    const fits = async () =>
      expect(
        await page.evaluate(
          () => document.documentElement.scrollWidth <= innerWidth,
        ),
      ).toBe(true);
    await fits();
    await page.locator(".task-link").click();
    await expect(page.locator(".filters label")).toHaveCount(8);
    await fits();
    await page.locator("td a").click();
    await expect(page.locator(".steps [aria-current]")).toBeVisible();
    await expect(page.locator(".steps .complete")).toHaveCount(2);
    await fits();
    await page.locator("nav button").last().click();
    const event = page.locator("article");
    await expect(event).toContainText("Demo assignment");
    await expect(event).not.toContainText("previous_assigned");
    await expect(event.locator("details")).toHaveCount(0);
    if (width < 800) {
      await page.locator(".jump-actions").click();
      await expect(page.locator(".next-label")).toBeInViewport();
    }
  }
  const workspace = page.locator(".workspace");
  const mainPanel = workspace.locator(":scope > section").first();
  const widths = async () => ({
    panel: (await mainPanel.boundingBox())!.width,
    workspace: (await workspace.boundingBox())!.width,
  });
  await expect(page.locator("#case-actions")).toBeVisible();
  const withActions = await widths();
  expect(withActions.panel).toBeLessThan(withActions.workspace);

  hasActions = false;
  await page.reload();
  await expect(mainPanel).toBeVisible();
  await expect(page.locator("#case-actions")).toHaveCount(0);
  const withoutActions = await widths();
  expect(withoutActions.panel).toBeCloseTo(withoutActions.workspace);
});
