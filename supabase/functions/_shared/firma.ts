// Chiavi e firme Ed25519. In base64: la chiave pubblica è "raw" (32 byte), la privata "pkcs8".

export const inBase64 = (byte: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(byte)));
/** Lancia un errore se il testo non è base64. */
export const daBase64 = (testo: string) => Uint8Array.from(atob(testo), (c) => c.charCodeAt(0));

export async function creaChiavi(): Promise<{ pubblica: string; privata: string }> {
  const coppia = (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])) as CryptoKeyPair;
  return {
    pubblica: inBase64(await crypto.subtle.exportKey("raw", coppia.publicKey)),
    privata: inBase64(await crypto.subtle.exportKey("pkcs8", coppia.privateKey)),
  };
}

export function chiavePubblicaValida(chiave: string): boolean {
  try {
    return daBase64(chiave).length === 32;
  } catch {
    return false;
  }
}

export async function firma(testo: string, privata: string): Promise<string> {
  const chiave = await crypto.subtle.importKey("pkcs8", daBase64(privata), "Ed25519", false, ["sign"]);
  return inBase64(await crypto.subtle.sign("Ed25519", chiave, new TextEncoder().encode(testo)));
}

/** false anche quando la firma o la chiave sono malformate. */
export async function firmaValida(testo: string, firmaBase64: string, pubblica: string): Promise<boolean> {
  if (!chiavePubblicaValida(pubblica)) return false;
  try {
    const chiave = await crypto.subtle.importKey("raw", daBase64(pubblica), "Ed25519", false, ["verify"]);
    return await crypto.subtle.verify("Ed25519", chiave, daBase64(firmaBase64), new TextEncoder().encode(testo));
  } catch {
    return false;
  }
}
