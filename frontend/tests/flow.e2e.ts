import { test, expect } from "@playwright/test";
test("manual case including correction and role boundaries", async ({
  page: p,
}) => {
  const button = (name: string) => p.getByRole("button", { name, exact: true });
  const click = async (name: string) => button(name).click();
  const modal = p.getByRole("alertdialog");
  async function confirmAction(name: string) {
    await click(name);
    await expect(modal).toContainText("KS-1001");
    await modal.getByRole("button", { name: "Confirm", exact: true }).click();
  }
  p.on("pageerror", (e) => console.log(e.message));
  p.on("response", (r) => {
    if (r.status() >= 400) console.log(r.status(), r.url());
  });
  async function login(role: string) {
    await p.goto("/");

    await p.locator("input[type=email]").fill(role + "@krushisetu.demo");
    await p.locator("input[type=password]").fill(process.env.PASSWORD!);
    await p.locator("form .primary").click();
    await expect(p.locator(".metrics")).toBeVisible();
  }
  async function switchRole(role: string) {
    await click("Sign out");
    await p.locator("input[type=email]").waitFor();
    await login(role);
    await open();
  }
  async function open() {
    await p.goto("/?view=list&id=KS-1001");
    await expect(p.locator(".steps")).toBeVisible();
  }
  async function verify(kind: string) {
    await click(kind + " · Pending");
    await p.getByLabel("Save document review").selectOption("verified");
    await confirmAction("Save document review");
    await expect(button(kind + " · Verified")).toBeVisible();
  }
  await login("taluka");
  await expect(button("आढावा")).toBeVisible();
  await p.waitForTimeout(1800);
  await p.screenshot({ path: "../docs/dashboard.png", fullPage: true });
  await p.locator("header select").selectOption("en");
  await click("Applications");
  await p.getByPlaceholder("Name or reference").fill("KS-1001");
  await expect(p.locator("tbody tr")).toHaveCount(1);
  await p.getByRole("link", { name: "Open" }).click();
  await click("AI assistance");
  const drawer = p.getByRole("dialog", { name: "AI assistance" });
  await expect(drawer).toBeVisible();
  await click("Explain findings");
  await expect(p.locator(".Toastify__toast--error")).toContainText(
    "AI unavailable",
  );
  await p.keyboard.press("Escape");
  await expect(drawer).toHaveCount(0);
  await click("Dismiss notification");
  await expect(p.locator(".Toastify__toast--error")).toHaveCount(0);
  await p.getByLabel("Remarks / reason").fill("missing");
  await p.getByLabel("Correction stage").selectOption({ index: 1 });
  await click("Return for correction");
  await modal.getByRole("button", { name: "Cancel" }).click();
  await expect(modal).toHaveCount(0);
  await expect(p.getByLabel("Remarks / reason")).toHaveValue("missing");
  await confirmAction("Return for correction");
  await expect(p.locator(".Toastify__toast--success")).toContainText(
    "Saved · KS-1001",
  );
  await confirmAction("Demo • Receive correction");
  await expect(button("Confirm verification")).toBeVisible();
  await click("Documents");
  for (const kind of [
    "7/12 extract",
    "8-A extract",
    "Identity reference",
    "Power bill",
  ])
    await verify(kind);
  await confirmAction("Confirm verification");
  await expect(button("Issue pre-sanction")).toBeVisible();
  await p.getByLabel("Remarks / reason").fill("Reviewed");
  await confirmAction("Issue pre-sanction");
  await confirmAction("Demo • Receive installation invoice");
  await expect(button("Open purchase invoice")).toBeVisible();
  await p.locator(".actions select").first().selectOption({ index: 1 });
  await expect(button("Verify invoice and assign")).toBeDisabled();
  await click("Open purchase invoice");
  await p.getByLabel("Save document review").selectOption("verified");
  await expect(button("Verify invoice and assign")).toBeDisabled();
  await confirmAction("Save document review");
  await expect(button("Verify invoice and assign")).toBeEnabled();
  await confirmAction("Verify invoice and assign");
  await expect(p.locator(".badge")).toHaveText("Inspection pending");
  await switchRole("field");
  await confirmAction("Start inspection");
  await p.setViewportSize({ width: 390, height: 844 });
  await expect(button("Save draft")).toBeVisible();
  for (let i = 0; i < 5; i++)
    await p
      .locator(".question")
      .nth(i)
      .getByRole("button", { name: i === 4 ? "No" : "Yes", exact: true })
      .click();
  await p
    .getByLabel("Inspection date")
    .fill(new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Kolkata" }));
  await p
    .getByRole("textbox", { name: "Inspection report", exact: true })
    .fill("System operational");
  await click("AI assistance");
  await expect(drawer).toBeVisible();
  await click("Close AI assistance");
  await expect(
    p.getByRole("textbox", { name: "Inspection report", exact: true }),
  ).toHaveValue("System operational");
  await p.screenshot({ path: "../docs/inspection.png", fullPage: true });
  await confirmAction("Confirm and submit report");
  await expect(p.locator(".badge")).toHaveText("Recommendation");
  await expect(button("Approve")).toHaveCount(0);
  await p.setViewportSize({ width: 1280, height: 800 });
  await switchRole("taluka");
  await confirmAction("Recommend subsidy");
  await expect(p.locator(".badge")).toHaveText("Final review");
  await switchRole("district");
  await confirmAction("Approve");
  await expect(p.locator(".badge")).toHaveText("Approved");
  await p.locator("nav button").last().click();
  for (const action of [
    "Issue pre-sanction",
    "Verify invoice and assign",
    "Confirm and submit report",
    "Recommend subsidy",
    "Approve",
  ])
    await expect(
      p.locator("article").filter({ hasText: action }).first(),
    ).toBeVisible();
});
