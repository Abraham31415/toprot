// Test payments (Dec 22). A payment made while the provider runs on test keys moves no real money, so it is marked is_test and the
// admin figures (payments_live in the database) leave it out. The mark is set when the payment is created and again when it is
// confirmed. A database without migration 20270209090000 has no is_test column: the update then fails quietly and nothing else changes.

type PaymentsTable = { from: (table: "payments") => { update: (v: { is_test: boolean }) => { eq: (c: "tx_ref", v: string) => PromiseLike<unknown> } } };

/** Marks the payment with this reference as a test run when `mode` is "test". Never throws. */
export async function markIfTest(db: unknown, txRef: string, mode: string | null | undefined): Promise<boolean> {
  if (mode !== "test" || !txRef) return false;
  try {
    await (db as PaymentsTable).from("payments").update({ is_test: true }).eq("tx_ref", txRef);
    return true;
  } catch {
    return false;
  }
}
