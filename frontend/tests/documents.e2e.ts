import { expect, test } from "@playwright/test";

test("distinguishes selecting, uploading, and verifying a document", async ({
  page,
}) => {
  let documentState = "";
  const stage = "DOCUMENT_VERIFICATION";
  await page.route("**/api/v1/**", async (route) => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith("/documents") && route.request().method() === "POST") {
      documentState = "pending";
      return route.fulfill({ json: {} });
    }
    if (
      path.endsWith("/verification") &&
      route.request().method() === "PATCH"
    ) {
      documentState = "verified";
      return route.fulfill({ json: {} });
    }
    if (path.endsWith("/preview"))
      return route.fulfill({ body: "Synthetic evidence" });
    return route.fulfill({
      json: path.endsWith("/me")
        ? { id: 1, name: "Demo Officer", role: "taluka", language: "en" }
        : path.endsWith("/summary")
          ? { stages: [stage] }
          : path.endsWith("/KS-DOC")
            ? {
                version:
                  documentState === "verified" ? 3 : documentState ? 2 : 1,
                id: "KS-DOC",
                name: "Demo applicant",
                status: stage,
                days: 0,
                created: "2026-01-01",
                actions: ["confirm-verification"],
                photos: [],
                history: [],
                config: { docs: ["identity"], questions: [] },
                documents: documentState
                  ? [
                      {
                        id: "synthetic-id",
                        kind: "identity",
                        filename: "Demo evidence.pdf",
                        state: documentState,
                        fields: {},
                      },
                    ]
                  : [],
                checks: [
                  {
                    id: "identity",
                    result: documentState === "verified" ? "PASS" : "UNKNOWN",
                  },
                ],
              }
            : {},
    });
  });
  await page.goto("/?view=list&id=KS-DOC");
  const confirm = page.getByRole("button", {
    name: "Confirm verification",
    exact: true,
  });
  await expect(confirm).toBeDisabled();
  await page.locator('input[type="file"]').setInputFiles({
    name: "Demo evidence.pdf",
    mimeType: "application/pdf",
    buffer: Buffer.from("%PDF demo"),
  });
  await expect(
    page.getByText("Selected for upload · Demo evidence.pdf"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Upload", exact: true }).click();
  await expect(
    page.getByText("File uploaded · Demo evidence.pdf"),
  ).toBeVisible();
  await expect(
    page.getByText("Selected for upload · Demo evidence.pdf"),
  ).toHaveCount(0);
  await expect(confirm).toBeDisabled();
  await page.reload();
  await expect(
    page.getByText("File uploaded · Demo evidence.pdf"),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Review document · Identity reference" }),
  ).toBeVisible();
  await page
    .locator("#verification-help")
    .getByRole("button", { name: "Identity reference · Pending →" })
    .click();
  const review = page.locator("#document-review");
  await expect(review).toBeFocused();
  const status = review.getByLabel("Review status");
  await expect(status).toBeInViewport();
  const controlBox = await status.boundingBox();
  const previewBox = await review.locator("iframe").boundingBox();
  expect(controlBox!.y).toBeLessThan(previewBox!.y);
  await status.selectOption("verified");
  await page.getByRole("button", { name: "Save document review" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(confirm).toBeEnabled();
});
