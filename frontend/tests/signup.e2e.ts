import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  if (process.env.TEST_BACKEND)
    await page.route("**/api/v1/**", async (route) => {
      const url = new URL(route.request().url());
      const response = await route.fetch({
        url: process.env.TEST_BACKEND + url.pathname + url.search,
      });
      await route.fulfill({ response });
    });
});
test("request a role, wait for approval and sign in with the granted role", async ({
  page,
}) => {
  test.skip(
    !process.env.TEST_ADMIN_PASSWORD,
    "Use an isolated database with a test administrator",
  );
  await page.goto("/");
  await page.getByRole("button", { name: "नवीन खाते तयार करा" }).click();
  await page.locator(".language-select").selectOption("en");
  const email = "field-" + Date.now() + "@krushisetu.demo";
  const password = "Synthetic-1234";
  await page.getByLabel("Employee ID").fill("EMP" + Date.now());
  await page.getByLabel("Mobile number").fill("9000000000");
  const role = page.getByLabel("Requested role");
  await expect(role.locator("option")).toHaveCount(3);
  await role.selectOption("district");
  await expect(page.getByLabel("Taluka", { exact: true })).toHaveCount(0);
  await page.getByLabel("Full name").fill("Demo Officer");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByLabel("Confirm password").fill("wrong");
  await page.locator("form .primary").click();
  await expect(page.getByText("Passwords do not match.")).toBeVisible();
  await page.getByLabel("Confirm password").fill(password);
  await page.locator("form .primary").click();
  await expect(page.getByRole("status")).toContainText(
    "Registration submitted",
  );
  async function login(address: string, secret: string) {
    await page.locator("#auth-email").fill(address);
    await page.locator("#auth-password").fill(secret);
    await page.locator("form .primary").click();
  }
  await login(email, password);
  await expect(page.getByRole("status")).toContainText(
    "awaiting administrator approval",
  );
  await login("admin@krushisetu.demo", process.env.TEST_ADMIN_PASSWORD!);
  await page.locator(".account-row").filter({ hasText: email }).click();
  await page.getByLabel("Officer role").selectOption("taluka");
  await page.getByRole("button", { name: "Approve account" }).click();
  await page
    .getByRole("alertdialog")
    .getByRole("button", { name: "Confirm", exact: true })
    .click();
  await expect(
    page.locator(".account-row").filter({ hasText: email }),
  ).toContainText("Active");
  await page.locator("header .navbar-logout").click();
  await login(email, password);
  await expect(page.locator("header")).toContainText(
    "Taluka agricultural officer",
  );
  await expect(page.locator(".metrics")).toBeVisible();
});

test("inline errors, translation and independent visibility controls", async ({
  page,
}) => {
  await page.goto("/");
  const submit = page.locator("form .primary");
  await submit.click();
  await expect(page.locator("#auth-email-error")).toHaveText("ईमेल पत्ता लिहा.");
  await expect(page.locator("#auth-password-error")).toHaveText("पासवर्ड लिहा.");
  await page.locator(".language-select").selectOption("en");
  await expect(page.locator("#auth-email-error")).toHaveText(
    "Enter your email address.",
  );
  const email = page.locator("#auth-email");
  const password = page.locator("#auth-password");
  await email.fill("invalid");
  await password.fill("abc");
  await submit.click();
  await expect(page.locator("#auth-email-error")).toContainText("valid email");
  await page
    .getByRole("button", { name: "Show password", exact: true })
    .click();
  await expect(password).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Create a new account" }).click();
  await expect(password).toHaveAttribute("type", "password");
  await submit.click();
  await expect(page.locator(".auth-field [role=alert]")).toHaveCount(6);
  await page.locator("#auth-name").fill("123");
  await password.fill("क".repeat(25));
  await page.locator("#auth-confirm").fill("abc");
  await submit.click();
  await expect(page.locator("#auth-name-error")).toBeVisible();
  await expect(page.locator("#auth-password-error")).toContainText("72 UTF-8");
  await expect(page.locator("#auth-confirm-error")).toBeVisible();
  await page
    .getByRole("button", { name: "Show confirmation password" })
    .click();
  await expect(page.locator("#auth-confirm")).toHaveAttribute("type", "text");
  await expect(password).toHaveAttribute("type", "password");
  await page.locator("#auth-name").fill("माया पाटील");
  for (const [candidate, missing] of [
    ["lowercase1!", "uppercase"],
    ["UPPERCASE1!", "lowercase"],
    ["NoNumbers!", "number"],
    ["NoSpecial1 ", "special character"],
  ]) {
    await password.fill(candidate);
    await expect(page.locator("#auth-password-error")).toContainText(missing);
  }
  await password.fill("DemoReviewer123!");
  await page.locator("#auth-confirm").fill("DemoReviewer123!");
  await page.locator("#auth-employee_id").fill("ABC123");
  await page.locator("#auth-mobile").fill("9000000000");
  await email.fill("field@krushisetu.demo");
  await submit.click();
  await expect(page.locator("form p[role=alert]")).toContainText(
    "Unable to register",
  );
});
