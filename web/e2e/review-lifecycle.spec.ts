import { expect, test, type Page } from "@playwright/test";
import path from "node:path";
import { fileURLToPath } from "node:url";

const webDir = path.dirname(fileURLToPath(import.meta.url));
const sample = (name: string) => path.resolve(webDir, "../../samples", name);

async function chooseRole(page: Page, name: string) {
  const switchUser = page.getByRole("button", { name: "Switch user" });
  if (await switchUser.isVisible().catch(() => false)) await switchUser.click();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(page.getByRole("button", { name: "Switch user" })).toBeVisible();
}

async function answerJudgeQuestions(page: Page) {
  await page.getByRole("link", { name: /AI Judge/ }).click();
  const answers = page.locator("form.questions textarea");
  await expect(answers).toHaveCount(3);
  for (let index = 0; index < 3; index++) {
    await answers.nth(index).fill("We will validate this before launch.");
    await expect(answers.nth(index)).toHaveValue("We will validate this before launch.");
  }
  await page.getByRole("button", { name: "Submit answers" }).click();
  await expect(page.getByText("All questions answered. Stage 1 is open for reviewers.")).toBeVisible();
}

async function openProject(page: Page, projectRoute: string) {
  await page.goto(projectRoute);
  await expect(page.getByRole("heading", { name: "Credit limit scoring" })).toBeVisible();
}

async function checkStage(page: Page, labels: string[]) {
  for (const label of labels) await page.getByLabel(label).check();
}

test("completes fixes, re-upload, all three review stages, and report rendering", async ({ page }) => {
  await page.goto("/");
  await chooseRole(page, "Asha Rao");

  await page.getByLabel("Project name").fill("Credit limit scoring");
  await page.getByLabel(/What does it do/).fill("Predicts repayment to set credit limits. Reported accuracy: 94%.");
  await page.getByLabel("Project files").setInputFiles(sample("fixable-credit-scoring-v1.ipynb"));
  await page.getByRole("button", { name: "Upload and analyse" }).click();
  await expect(page.getByRole("heading", { name: "Credit limit scoring" })).toBeVisible();
  await expect(page.getByText("Accuracy is reported on the training data only")).toBeVisible({ timeout: 15_000 });

  await answerJudgeQuestions(page);
  const projectId = new URL(page.url()).hash.match(/#\/projects\/([^/]+)/)?.[1];
  expect(projectId).toBeTruthy();
  const projectRoute = `/#/projects/${projectId}/review`;

  await chooseRole(page, "Meera Iyer");
  await openProject(page, projectRoute);
  await page.getByLabel("Fixes for the team (one per line)").fill("Report accuracy on a held-out test set.");
  await page.getByRole("button", { name: "Request fixes" }).click();
  await expect(page.getByText("Stage 1: fixes requested")).toBeVisible();

  await chooseRole(page, "Asha Rao");
  await openProject(page, projectRoute);
  await page.getByLabel("Project files").setInputFiles(sample("fixable-credit-scoring-v2.ipynb"));
  await page.getByRole("button", { name: "Upload new version" }).click();
  await expect(page.getByText(/The AI Judge has 3 questions for you/)).toBeVisible({ timeout: 15_000 });
  await answerJudgeQuestions(page);

  const stage1Checklist = [
    "Does the code match the description?",
    "Is personal data protected?",
    "Are secrets kept out of the code?",
    "Is the business need clear?",
  ];
  for (const reviewer of ["Meera Iyer", "Daniel Fernandes"]) {
    await chooseRole(page, reviewer);
    await openProject(page, projectRoute);
    await checkStage(page, stage1Checklist);
    await page.getByRole("button", { name: "Pass to Stage 2" }).click();
  }

  const stage2Checklist = [
    "Is the data use lawful and consented?",
    "Is unfair treatment of groups ruled out?",
    "Is the harm from a wrong answer acceptable?",
  ];
  for (const reviewer of ["Priya Menon", "Arjun Patel"]) {
    await chooseRole(page, reviewer);
    await openProject(page, projectRoute);
    await checkStage(page, stage2Checklist);
    await page.getByRole("button", { name: "Accept" }).click();
  }

  const stage3Checklist = [
    "Are earlier issues resolved?",
    "Is the value worth the risk?",
    "Can it be monitored and switched off?",
  ];
  const ratings = { Feasibility: 8, Value: 7, "Real-world validity": 6, "Privacy and security": 9, "Ethics and compliance": 8 };
  for (const reviewer of ["Kavita Nair", "Sam Okafor"]) {
    await chooseRole(page, reviewer);
    await openProject(page, projectRoute);
    await checkStage(page, stage3Checklist);
    for (const [criterion, rating] of Object.entries(ratings)) {
      await page.getByLabel(new RegExp(criterion)).fill(String(rating));
    }
    await page.getByRole("button", { name: "Submit score" }).click();
  }

  await page.getByRole("link", { name: "Report" }).click();
  const report = page.getByRole("article", { name: "Credit limit scoring" });
  await expect(report.getByRole("heading", { name: "Credit limit scoring" })).toBeVisible();
  await expect(report.getByText("75", { exact: true })).toBeVisible();
  await expect(report.getByRole("heading", { name: "Approval score" })).toBeVisible();
  await expect(report.getByRole("region", { name: "Decision history" }).getByRole("row")).toHaveCount(8);
  await expect(report.getByText(/Audit log \(\d+ events\)/)).toBeVisible();
});
