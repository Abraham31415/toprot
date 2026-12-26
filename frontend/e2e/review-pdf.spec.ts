import { randomUUID } from "node:crypto";
import { expect, test, type Page } from "@playwright/test";
import { expectHealthyPage, watchErrors } from "./helpers/checks";
import { needsTestDatabase } from "./helpers/env";
import { adminClient, readSeed } from "./helpers/seed";

// The study's own PDF beside the decision, at full-text screening and in risk of bias: a review with one study included at full text
// and its PDF linked in the Library. On a laptop the PDF sits in the right-hand column; on a phone it opens over the lower part of
// the screen. (Asking the AI is not run here: the test server has no AI key.)
needsTestDatabase();

const TITLE = "Free spectacles and wear among Kampala school children: a cluster trial";

/** A one-page PDF with a line of text, built by hand so no file is needed. */
function onePagePdf(text: string): Buffer {
  const objs = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    null,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  const stream = `BT /F1 12 Tf 72 760 Td (${text}) Tj ET`;
  objs[3] = `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`;
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objs.forEach((o, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((n) => `${String(n).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

/** A review project of its own with one study included at full text and its PDF linked to it. */
async function seedReviewWithPdf(userId: string): Promise<string> {
  const db = adminClient();
  const must = <T>(r: { data: T; error: { message: string } | null }, what: string): T => { if (r.error) throw new Error(`${what}: ${r.error.message}`); return r.data; };
  const study = must(await db.from("studies").insert({ owner_id: userId, title: "Spectacle wear review (PDF)" }).select("id").single(), "project") as { id: string };
  must(await db.from("protocol_versions").insert({ study_id: study.id, version_number: 1, status: "draft", study_title: "Spectacle wear review (PDF)", study_design: "Systematic review and meta-analysis" }), "protocol");
  const ref = must(await db.from("study_references").insert({ study_id: study.id, identifier_type: "manual", title: TITLE, authors: ["Okello J"], year: 2022 }).select("id").single(), "reference") as { id: string };
  must(await db.from("reference_screening").insert({ study_id: study.id, reference_id: ref.id, title_abstract: "include", full_text: "include" }), "screening");
  const text = "Allocation used sealed opaque envelopes prepared by an independent statistician.";
  const file = onePagePdf(text);
  const docId = randomUUID();
  const path = `${userId}/${docId}.pdf`;
  must(await db.storage.from("research-pdfs").upload(path, file, { contentType: "application/pdf" }), "upload");
  must(await db.from("pdf_documents").insert({ id: docId, owner_id: userId, title: "Okello 2022 spectacles trial", original_filename: "okello-2022.pdf", storage_path: path, file_size: file.length, page_count: 1, char_count: text.length, status: "ready" }), "pdf");
  must(await db.from("pdf_chunks").insert({ document_id: docId, page: 1, idx: 0, text }), "pdf text");
  must(await db.from("pdf_document_projects").insert({ document_id: docId, study_id: study.id, reference_id: ref.id }), "filing");
  return study.id;
}

async function expectPdfBeside(page: Page, decision: { boundingBox: () => Promise<{ x: number; y: number; width: number; height: number } | null> }) {
  const pane = page.getByRole("complementary", { name: "Study PDF" });
  await expect(pane).toBeVisible();
  await expect(pane.getByText("Page 1 of 1")).toBeVisible();
  await expect(pane.getByTestId("pdf-page")).toBeVisible();
  const p = await pane.boundingBox();
  const d = await decision.boundingBox();
  const vw = page.viewportSize()!;
  expect(p && d).toBeTruthy();
  if (vw.width >= 1024) expect(p!.x).toBeGreaterThanOrEqual(d!.x + d!.width / 2);
  else expect(p!.y).toBeGreaterThan(vw.height / 3);
  expect(p!.x + p!.width).toBeLessThanOrEqual(vw.width + 1);
  await pane.getByRole("button", { name: "Close the PDF" }).click();
  await expect(pane).toHaveCount(0);
}

test("the study's PDF opens beside the full-text decision and the risk-of-bias assessment", async ({ page }, info) => {
  const seed = readSeed(info.project.name);
  const studyId = await seedReviewWithPdf(seed.userId);
  const errors = watchErrors(page);

  await page.goto(`/studies/${studyId}/screening`);
  await expectHealthyPage(page, errors);
  await page.getByRole("tab", { name: "2. Screening" }).click();
  await page.getByRole("group", { name: "Stage" }).getByRole("button", { name: "Full text" }).click();
  await page.getByLabel("Show").selectOption("all");
  const record = page.getByRole("listitem").filter({ has: page.getByText(TITLE, { exact: true }) });
  await record.getByRole("button", { name: "Open PDF" }).click();
  await expectPdfBeside(page, record);

  await page.goto(`/studies/${studyId}/risk-of-bias`);
  await expectHealthyPage(page, errors);
  const study = page.getByRole("listitem").filter({ hasText: TITLE });
  await study.getByRole("button", { name: "Assess" }).click();
  await study.getByRole("button", { name: "Open PDF" }).click();
  await expectPdfBeside(page, study.getByLabel("Result or outcome assessed"));
});
