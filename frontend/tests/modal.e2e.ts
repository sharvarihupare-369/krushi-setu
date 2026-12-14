import { test, expect } from "@playwright/test";
test("long confirmation keeps actions visible across screen sizes", async ({
  page,
}) => {
  const stages = [
    "DOCUMENT_VERIFICATION",
    "PRE_SANCTION_PENDING",
    "AWAITING_INSTALLATION",
  ];
  await page.route("**/api/v1/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    const json = path.endsWith("/me")
      ? { name: "Demo", role: "taluka", id: 1 }
      : path.endsWith("/summary")
        ? { stages }
        : path.includes("/applications/")
          ? {
              id: "KS-1008",
              status: stages[2],
              actions: ["submit-installation"],
              name: "Demo applicant",
              created: "2026-01-01",
              days: 1,
              reason: "waiting",
              owner: "taluka",
              photos: [],
              history: [],
              config: { questions: [], docs: [] },
            }
          : {};
    return route.fulfill({ json });
  });
  await page.goto("/?view=list&id=KS-1008");
  for (const locale of ["mr", "en"]) {
    if (locale === "en")
      await page.locator(".language-select").selectOption("en");
    await page
      .locator(".actions textarea")
      .fill("तपासणी अहवाल • Inspection summary\n".repeat(40) + "X".repeat(180));
    await page.locator(".actions .primary").click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible();
    for (const [width, height] of [
      [1440, 850],
      [1024, 768],
      [768, 1024],
      [390, 844],
      [320, 568],
      [667, 320],
    ]) {
      await page.setViewportSize({ width, height });
      const box = await dialog.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(Math.min(600, width - 32));
      expect(box!.width).toBeLessThan(width);
      expect(box!.y).toBeGreaterThan(0);
      const body = dialog.locator(".decision-body");
      expect(
        await body.evaluate(
          (el) =>
            el.scrollWidth <= el.clientWidth &&
            el.scrollHeight > el.clientHeight,
        ),
      ).toBe(true);
      await body.evaluate((el) => {
        el.scrollTop = el.scrollHeight;
      });
      for (const button of await dialog.getByRole("button").all())
        await expect(button).toBeInViewport({ ratio: 1 });
    }
    await dialog.locator(".decision-close").click();
    await expect(dialog).toHaveCount(0);
    await expect(page.locator(".actions textarea")).toHaveValue(
      /Inspection summary/,
    );
    await page.locator(".actions .primary").click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
  }
  await page.reload();
  const header = page.locator("header");
  await expect(header.getByRole("combobox")).toHaveValue("en");
  await page.setViewportSize({ width: 320, height: 568 });
  const logout = header.getByRole("button", { name: "Sign out" });
  const language = header.getByRole("combobox");
  await expect(language).toHaveCSS("padding-right", "38px");
  await language.focus();
  await page.keyboard.press("Tab");
  await expect(logout).toBeFocused();
  await expect(logout).not.toHaveCSS("outline-color", "rgb(221, 148, 34)");
  await expect(logout).toBeInViewport({ ratio: 1 });
  await expect(page.locator("aside .navbar-logout")).toHaveCount(0);
  const request = page.waitForRequest("**/auth/logout");
  await logout.click();
  expect((await request).method()).toBe("POST");
});
