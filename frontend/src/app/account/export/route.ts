import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { exportFor } from "@/lib/account/server";

export const dynamic = "force-dynamic";

/** "Download my data": everything we hold about the signed-in person, as one JSON file. */
export async function GET() {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Sign in to download your data." }, { status: 401 });
  try {
    const body = JSON.stringify(await exportFor(user), null, 2);
    const day = new Date().toISOString().slice(0, 10);
    return new NextResponse(body, {
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="toprot-data-${day}.json"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) {
    console.error(JSON.stringify({ evt: "account_export_error", msg: (e as Error).message.slice(0, 200) }));
    return NextResponse.json({ error: "Your data could not be gathered just now. Try again in a minute." }, { status: 500 });
  }
}
