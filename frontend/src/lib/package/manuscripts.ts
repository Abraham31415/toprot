import type { CslItem } from "@/lib/refs/convert";
import type { Doc } from "@/lib/writing/doc";
import type { FigureImage } from "@/lib/writing/docx";
import type { LoadedStyle } from "@/lib/csl/client";
import { safeSegment, type PackageEntry } from "./build";

// The manuscripts part of the publication package: each manuscript as a Word file, formatted on the server with the
// citation style saved on that manuscript. Citations only ever render from the study's own saved references.
// A manuscript that cannot be formatted is still exported, without formatted citations, and the README says so.

export type ManuscriptRow = { id: string; title: string; style_id: string; content: Doc };

export const MAX_MANUSCRIPTS = 30;

export function sniffImage(bytes: Uint8Array): FigureImage["type"] | null {
  if (bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "png";
  if (bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (bytes.length > 6 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "gif";
  return null;
}

export type ManuscriptOptions = {
  manuscripts: ManuscriptRow[];
  items: CslItem[];
  loadStyle: (id: string) => Promise<LoadedStyle>;
  /** Raw bytes of a figure in storage, or null. */
  loadFigure: (path: string) => Promise<Uint8Array | null>;
};

export async function collectManuscripts(o: ManuscriptOptions): Promise<{ entries: PackageEntry[]; notes: string[] }> {
  const entries: PackageEntry[] = [];
  const notes: string[] = [];
  if (!o.manuscripts.length) return { entries, notes: ["This study has no manuscripts."] };
  const [{ buildDocx }, { formatManuscript }, { Packer }] = await Promise.all([import("@/lib/writing/docx"), import("@/lib/writing/format"), import("docx")]);
  const fetchImage = async (p: string): Promise<FigureImage | null> => {
    const data = await o.loadFigure(p);
    const type = data ? sniffImage(data) : null;
    return data && type ? { data, type } : null;
  };

  for (const m of o.manuscripts.slice(0, MAX_MANUSCRIPTS)) {
    let fmt = null, styleTitle = "";
    try {
      const style = await o.loadStyle(m.style_id);
      styleTitle = style.title;
      fmt = formatManuscript(m.content, o.items, style, { reuse: false });
      if (fmt.missing.length) notes.push(`${m.title}: ${fmt.missing.length} citation(s) point to references that are no longer saved, so they are left blank.`);
    } catch {
      notes.push(`${m.title}: the citation style "${m.style_id}" could not be loaded or applied, so citations and the reference list are not formatted in this file.`);
    }
    try {
      const doc = await buildDocx(m.content, fmt, { title: m.title, fetchImage });
      const data = new Uint8Array(await Packer.toBuffer(doc));
      entries.push({ path: `manuscripts/${safeSegment(m.title, "manuscript", 60)}.docx`, data, description: `Manuscript "${m.title}"${styleTitle && fmt ? `, citations in ${styleTitle}` : ""}` });
    } catch {
      notes.push(`${m.title}: the Word file could not be built and was left out. Export it from the editor instead.`);
    }
  }
  if (o.manuscripts.length > MAX_MANUSCRIPTS) notes.push(`Only the ${MAX_MANUSCRIPTS} most recently edited manuscripts are included.`);
  return { entries, notes };
}
