/** Credits as people read them: "38.8 credits", never "38.822", which reads as thousands in many places. */
export function creditsText(n: number): string {
  const v = Math.round(n * 10) / 10;
  return `${v.toLocaleString("en-GB", { maximumFractionDigits: 1 })} credit${v === 1 ? "" : "s"}`;
}
