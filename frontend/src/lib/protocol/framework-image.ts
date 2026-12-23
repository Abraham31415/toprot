import { canvasSize, frameworkSvg, type Framework } from "./framework";

/** The framework as a PNG, drawn by the browser from its SVG at twice the canvas size. Browser only. */
export function frameworkPng(fw: Framework): Promise<Blob | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement("canvas");
      const size = canvasSize(fw);
      c.width = size.width * 2; c.height = size.height * 2;
      const ctx = c.getContext("2d");
      if (!ctx) { resolve(null); return; }
      ctx.scale(2, 2);
      ctx.drawImage(img, 0, 0);
      c.toBlob((b) => resolve(b), "image/png");
    };
    img.onerror = () => resolve(null);
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(frameworkSvg(fw))}`;
  });
}
