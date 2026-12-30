// Il foglio con una Conversazione di un'altra Scuola, e i badge dei suoi Messaggi non letti.
import { $, adesioniAltrove, adesioniMembri, copie, me, membri, scuoleFederazione, statoScambi } from "./bacheca";
import { mostraBadge } from "./badge";
import {
  type ConversazioneAltrove, type DoveConversazione, type StatoConversazione, apriConversazioneAltrove, esitoInvio, messaggiAltroveHTML, notaConversazione,
} from "./conversazione-altrove";
import { nomeScuola } from "./federazione";
import { nomeTesto, senzaReferenti } from "./membro";
import { type NonLettiAltrove, type RispostaNonLetti, avviaNonLettiAltrove, quantiNonLettiAltrove } from "./non-letti-altrove";
import { AVVISO_REFERENTI, privataTraScuole } from "./referenti-conversazioni";
import { chiediAlServer } from "./server";

// I Messaggi stanno nell'altra Scuola: si chiedono ogni 5 secondi finché il foglio è aperto e si vede.

export let ca: {
  conv: ConversazioneAltrove; stato: StatoConversazione; da: HTMLElement; referente: boolean; privata: boolean;
  dove: Parameters<typeof apriConversazioneAltrove>[0];
} | null = null;
/** Perché l'ultimo Messaggio non è partito; resta finché non se ne manda uno. */
let caErrore = "";

function renderCa() {
  if (!ca) return;
  const box = $("#caList");
  const inFondo = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = messaggiAltroveHTML(ca.stato, scuoleFederazione);
  if (inFondo) box.scrollTop = box.scrollHeight;
  const attivo = ca.stato.esito === "ok" && ca.stato.scrivere;
  $<HTMLTextAreaElement>("#caIn").disabled = !attivo;
  $<HTMLButtonElement>("#caSend").disabled = !attivo;
  $("#caNota").textContent = caErrore
    || (ca.referente && ca.stato.esito === "ok" ? "La leggi come Referente: non puoi scrivere." : notaConversazione(ca.stato, senzaReferenti(membri)));
}

function apriConversazioneDiFuori(b: HTMLElement) {
  const dove = { scuola: b.dataset.scuola!, annuncio: b.dataset.annuncio!, gruppo: b.dataset.conversazione === "true" };
  const copia = copie.find((c) => c.scuola_id === dove.scuola && c.id === dove.annuncio);
  const tipo = adesioniAltrove.find((a) => a.scuola_id === dove.scuola && a.annuncio_id === dove.annuncio)?.tipo ?? copia?.tipo;
  const privata = !!tipo && privataTraScuole(tipo, dove.gruppo);
  const quale = privata ? "Conversazione privata con gli Autori" : tipo ? "Conversazione di gruppo" : "Conversazione";
  apriCa(dove, b, copia?.titolo, quale, privata);
}
/** Un Referente legge la Conversazione privata di un Membro in un'altra Scuola. */
function apriConversazioneMembro(b: HTMLElement) {
  const a = adesioniMembri.find((x) => x.id === Number(b.dataset.conversazioneMembro));
  if (!a) return;
  const titolo = copie.find((c) => c.scuola_id === a.scuola_id && c.id === a.annuncio_id)?.titolo;
  apriCa({ adesione: a.id }, b, titolo, `Conversazione privata di ${nomeTesto(a.utente_id, membri, me())}`, true, a.scuola_id);
}
function apriCa(
  dove: Parameters<typeof apriConversazioneAltrove>[0], b: HTMLElement, titolo: string | undefined, quale: string,
  privata: boolean, scuolaId = "adesione" in dove ? "" : dove.scuola,
) {
  chiudiConversazioneDiFuori(false);
  const scuola = nomeScuola(scuoleFederazione, scuolaId);
  $("#caTitle").textContent = `💬 ${titolo ?? "Conversazione"}`;
  $("#caSub").textContent = `${quale} · ${scuola}`;
  // Sempre visibile in una privata tra Scuole, anche prima che arrivino i Messaggi.
  $("#caAvviso").textContent = AVVISO_REFERENTI;
  $("#caAvviso").hidden = !privata;
  $<HTMLTextAreaElement>("#caIn").value = "";
  caErrore = "";
  const aperta = {
    stato: { esito: null, scrivere: false, messaggi: [] } as StatoConversazione, da: b,
    conv: null as unknown as ConversazioneAltrove, referente: "adesione" in dove, privata, dove,
  };
  ca = aperta;
  // Un Referente che legge la Conversazione di un Membro non la segna letta: non è sua.
  if (!aperta.referente) nonLettiAltrove?.azzera(dove as DoveConversazione);
  aperta.conv = apriConversazioneAltrove(dove, {
    chiedi: chiediAlServer,
    visibile: () => document.visibilityState === "visible",
    aggiorna: (stato) => { if (ca !== aperta) return; aperta.stato = stato; renderCa(); },
  });
  renderCa();
  $("#caBg").classList.add("open");
  $("#caSheet").focus();
}
function chiudiConversazioneDiFuori(focus = true) {
  if (!ca) return;
  const { conv, da, dove } = ca;
  conv.chiudi();
  ca = null;
  // Ciò che è arrivato mentre era aperta è letto.
  if (!("adesione" in dove)) nonLettiAltrove?.azzera(dove);
  $("#caBg").classList.remove("open");
  if (focus && da.isConnected) da.focus();
}
document.addEventListener("click", (e) => {
  const t = e.target as HTMLElement;
  const b = t.closest<HTMLElement>("[data-conversazione]");
  if (b) apriConversazioneDiFuori(b);
  const m = t.closest<HTMLElement>("[data-conversazione-membro]");
  if (m) apriConversazioneMembro(m);
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  ca?.conv.riprendi();
  nonLettiAltrove?.riprendi();
});

// ───────────────────────────── Messaggi non letti dalle altre Scuole
// Li conta la Scuola che ospita (non_letti_altrove): su "Altre scuole" il totale, su ogni pulsante della
// Conversazione il suo.

export let nonLettiAltrove: ReturnType<typeof avviaNonLettiAltrove> | null = null;
let elencoNonLettiAltrove: NonLettiAltrove[] = [];

export function avviaNonLettiAltrovePerLaBacheca() {
  nonLettiAltrove = avviaNonLettiAltrove({
    // Senza Adesioni altrove non c'è niente da chiedere: nessuna richiesta.
    chiedi: async <T,>(operazione: string, dati: unknown) =>
      statoScambi === "fuori" || !adesioniAltrove.some((a) => a.stato === "confermata" || a.stato === "chiusa")
        ? ({ conversazioni: [], spente: [] } satisfies RispostaNonLetti) as T
        : chiediAlServer<T>(operazione, dati),
    visibile: () => document.visibilityState === "visible",
    aggiorna: (elenco) => { elencoNonLettiAltrove = elenco; mostraNonLettiAltrove(); },
  });
}

/** Aggiorna i badge già nella pagina, senza ridisegnarla. */
export function mostraNonLettiAltrove() {
  const aperta = ca && !("adesione" in ca.dove) ? ca.dove : undefined;
  mostraBadge($("#altreNonLetti"), quantiNonLettiAltrove(elencoNonLettiAltrove, undefined, aperta));
  document.querySelectorAll<HTMLElement>("[data-conversazione]").forEach((b) => {
    const dove = { scuola: b.dataset.scuola!, annuncio: b.dataset.annuncio!, gruppo: b.dataset.conversazione === "true" };
    const el = b.querySelector<HTMLElement>(".badge");
    if (el) mostraBadge(el, quantiNonLettiAltrove(elencoNonLettiAltrove, dove, aperta));
  });
}
$("#caClose").addEventListener("click", () => chiudiConversazioneDiFuori());
$("#caBg").addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "caBg") chiudiConversazioneDiFuori(); });
// Prima degli altri fogli: si chiude solo questo, che sta sopra. Più su c'è solo quello per segnalare.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !ca || $("#sgBg").classList.contains("open")) return;
  e.preventDefault();
  e.stopImmediatePropagation();
  chiudiConversazioneDiFuori();
}, true);
$("#caForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const aperta = ca;
  const input = $<HTMLTextAreaElement>("#caIn");
  const testo = input.value.trim();
  if (!aperta || !testo) return;
  $<HTMLButtonElement>("#caSend").disabled = true;
  const esito = await aperta.conv.invia(testo);
  if (ca !== aperta) return;
  // Se non è partito il testo resta nel campo: riprovando, l'altra Scuola non lo raddoppia.
  caErrore = esitoInvio(esito);
  if (!caErrore && input.value.trim() === testo) input.value = "";
  renderCa();
  if (!caErrore) $("#caList").scrollTop = $("#caList").scrollHeight;
});
$("#caIn").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $<HTMLFormElement>("#caForm").requestSubmit();
  }
});
