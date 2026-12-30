// Realtime manda solo i cambiamenti di quando la connessione è viva, e non ripete quelli persi:
// con il computer in stop, la rete giù o la pagina a lungo nascosta la Bacheca resterebbe vecchia
// finché non la si ricarica. Qui si capisce quando c'è stata una pausa, e si chiede di rimettersi in pari.

const PAUSA = 30_000; // nascosta almeno così a lungo: vale la pena rileggere
const BATTITO = 10_000; // ogni quanto si guarda l'orologio
const SALTO = 60_000; // tra due battiti ne passa molto di più: il computer era in stop

type Pagina = Pick<Document, "addEventListener" | "visibilityState">;

/** Chiama riprendi dopo una pausa: pagina tornata visibile, rete tornata, computer risvegliato. */
export function dopoUnaPausa(riprendi: () => void, doc: Pagina = document, win: Pick<Window, "addEventListener"> = window) {
  let nascostaDal = doc.visibilityState === "hidden" ? Date.now() : 0;
  let ultimoBattito = Date.now();

  doc.addEventListener("visibilitychange", () => {
    if (doc.visibilityState === "hidden") { nascostaDal = Date.now(); return; }
    const pausa = nascostaDal && Date.now() - nascostaDal >= PAUSA;
    nascostaDal = 0;
    ultimoBattito = Date.now();
    if (pausa) riprendi();
  });
  win.addEventListener("online", () => riprendi());

  // Nascosta, i timer rallentano da soli: ci pensa il ritorno visibile.
  setInterval(() => {
    const ora = Date.now();
    const saltato = ora - ultimoBattito > SALTO;
    ultimoBattito = ora;
    if (saltato && !nascostaDal) riprendi();
  }, BATTITO);
}
