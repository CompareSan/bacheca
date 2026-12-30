// Le foto dei Racconti vengono ridimensionate nel browser prima del caricamento:
// lato lungo max 1600px, WebP. Lo Storage rifiuta comunque file oltre 2 MB.
export const MAX_FOTO = 5;
const LATO = 1600;

/** Con almeno una foto serve la conferma: persone riconoscibili maggiorenni e d'accordo. */
export function puoConcludere(nFoto: number, confermate: boolean): boolean {
  return nFoto === 0 || confermate;
}
const MAX_BYTES = 2 * 1024 * 1024;

export async function preparaFoto(file: File): Promise<Blob> {
  const img = await createImageBitmap(file);
  const scala = Math.min(1, LATO / Math.max(img.width, img.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(img.width * scala);
  canvas.height = Math.round(img.height * scala);
  canvas.getContext("2d")!.drawImage(img, 0, 0, canvas.width, canvas.height);
  img.close();
  for (const q of [0.82, 0.7, 0.55, 0.4]) {
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/webp", q));
    if (blob && blob.type === "image/webp" && blob.size <= MAX_BYTES) return blob;
  }
  throw new Error("Foto troppo grande anche dopo il ridimensionamento");
}
