// 123 We Start — bacheca. Vocabolario in GLOSSARY.md; le regole stanno nel database
// (supabase/migrations): qui la UI mostra solo le azioni permesse, ma è il DB a decidere.
import "./style.css";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { configurato, supabase } from "./supabase";
import { chiediAlServer } from "./server";
import { MAX_FOTO, preparaFoto, puoConcludere } from "./foto";
import { nuovoAnnuncio } from "./nuovo-annuncio";
import { VERSIONE_TERMINI, deveAccettareTermini } from "./termini";
import { ACCESSO_NON_RIUSCITO, accessoHTML, campiNomeHTML, passwordProvvisoriaHTML } from "./accesso";
import { dataNascita } from "./data-nascita";
import { type AdesioneAltrove, type Copia, altreScuoleHTML } from "./altre-scuole";
import { dopoUnaPausa } from "./dopo-una-pausa";
import type { Tipo } from "./annuncio";
import {
  $, type Annuncio, KINDS, adesioniAltrove, adesioniMembri, aggiornaDati, annunci, confermato, copie, esegui, esterni, impostaRicarica,
  impostaUtente, chiLegge, inFederazione, me, membri, messaggioErrore, propostaDi, scuoleFederazione, sonoReferente, statoScambi, toast, user, vuoto,
} from "./bacheca";
import { type DoveBadge, badgeVuotoHTML, mostraBadge } from "./badge";
import { avvisoTolte, daElencare } from "./mie-adesioni";
import { type ControlloScuole, type EsitoScuola, type ScuolaFederazione, type StatoScambi, scuoleFederazioneHTML } from "./federazione";
import { esc } from "./html";
import {
  AVVISO_SOLA_LETTURA, type DiChi, type Membro, type PersonaDaFuori, avatarAdesioneHTML, nomeAdesioneHTML, senzaReferenti,
} from "./membro";
import { messaggiHTML } from "./messaggi";
import { haDettagli, privateDi, schedaHTML } from "./scheda";
import { scuolaHTML } from "./scuola";
import { AVVISO_REFERENTI, conversazioniMembriHTML, conversazioniSenzaCopiaHTML } from "./referenti-conversazioni";
import { COLONNE_SEGNALAZIONI, type Segnalazione } from "./segnalazioni";
import { type Messaggio, motivoSolaLettura, unisciMessaggi } from "./conversazione";
// I fogli. L'ordine conta: è quello in cui ascoltano Esc.
import { aggiornaNascondiCopia } from "./foglio-nascondi-copia";
import { aggiornaAdesioni, apriAdesioni, chiudiAdesioni } from "./foglio-adesioni";
import { aggiornaAltrove, apriAltrove, chiudiAltrove } from "./foglio-aderire-altrove";
import { avviaNonLettiAltrovePerLaBacheca, mostraNonLettiAltrove, nonLettiAltrove } from "./foglio-conversazione-altrove";
import { mieAperte, renderMie } from "./foglio-mie-adesioni";
import { aggiornaCondivisione, apriCondivisione, chiudiCondivisione } from "./foglio-condivisione";
import { impostaPrivataNeiDettagli } from "./foglio-segnala";
import { aggiornaDaVedere, chiudiDaVedere } from "./foglio-da-vedere";
import { apriPassword, cambiaPassword, chiudiPassword } from "./foglio-password";
import { apriPersone, chiudiPersone } from "./foglio-persone";

type Tab = Tipo | "concluso" | "altre";

const CONCLUSI = { label: "Progetti conclusi", sub: "Quello che abbiamo fatto insieme", empty: "Ancora nessun progetto concluso.", invito: " Il primo sarà il vostro!" };
const ALTRE = { label: "Altre scuole", sub: "Cosa propongono e cercano le altre Scuole", empty: "", invito: "" };

// ───────────────────────────── Stato

let mioNome = "";
let nomeScuola = "";
const foto = new Map<string, string[]>();
const fotoInCorso = new Set<string>();
let channel: RealtimeChannel | null = null;
let tab: Tab = "proposta";
let newKind: Tipo = "proposta";
let doneTarget: string | null = null;
let query = "";

// ───────────────────────────── Utility

function notice(html: string) {
  $("#notice").innerHTML = html ? `<div class="note">${html}</div>` : "";
}
const nomeAdesione = (a: DiChi) => nomeAdesioneHTML(a, membri, esterni, me());
const avatarAdesione = (a: DiChi) => avatarAdesioneHTML(a, membri, esterni, me());
// ───────────────────────────── Schermate

function mostra(cosa: "gate" | "board") {
  const board = cosa === "board";
  $("#gate").hidden = board;
  if (board) $("#gate").innerHTML = ""; // qui dentro può esserci una password
  $("#board").hidden = !board;
  $("#nav").hidden = !board;
  $("#hero").hidden = !board;
  $("#scuolaBtn").textContent = board ? `${nomeScuola} ▾` : "";
}

function gateAccesso() {
  $("#gate").innerHTML = accessoHTML(configurato);
  mostra("gate");
}

/** `attuale`: la password provvisoria appena usata per entrare. Dopo aver ricaricato la pagina va riscritta. */
function gatePassword(attuale: string) {
  $("#gate").innerHTML = passwordProvvisoriaHTML(user?.email ?? "", attuale);
  mostra("gate");
}

function gateProfilo() {
  const { nome = "", cognome = "" } = user?.user_metadata ?? {};
  $("#gate").innerHTML = `
    <h2>Piacere!</h2>
    <p>Come ti chiami?</p>
    <form data-g="profilo">
      ${campiNomeHTML({ nome, cognome })}
      <label for="pGiorno">Data di nascita</label>
      <div class="data-nascita">
        <input class="field" id="pGiorno" inputmode="numeric" maxlength="2" placeholder="gg" aria-label="Giorno" autocomplete="bday-day" required>
        <span>/</span>
        <input class="field" id="pMese" inputmode="numeric" maxlength="2" placeholder="mm" aria-label="Mese" autocomplete="bday-month" required>
        <span>/</span>
        <input class="field" id="pAnno" inputmode="numeric" maxlength="4" placeholder="aaaa" aria-label="Anno" autocomplete="bday-year" required>
      </div>
      <p class="hint">Serve solo a verificare che tu abbia almeno 14 anni: non la conserviamo.</p>
      ${casellaTermini()}
      <div class="err" id="pErr"></div>
      <div class="row">
        <button type="button" class="btn ghost" data-g="logout">Esci</button>
        <button class="btn">Continua</button>
      </div>
    </form>`;
  mostra("gate");
}

/** Casella obbligatoria delle condizioni d'uso, con il link all'informativa (da leggere, non da accettare). */
const casellaTermini = () => `
      <label class="check"><input type="checkbox" id="pTermini" required>
        <span>Accetto le <a href="/termini" target="_blank" rel="noopener">condizioni d'uso</a></span></label>
      <p class="hint">Leggi <a href="/privacy" target="_blank" rel="noopener">come usiamo i tuoi dati</a>.</p>`;

/** Profilo già completo, ma senza la versione corrente delle condizioni d'uso. */
function gateTermini() {
  $("#gate").innerHTML = `
    <h2>Condizioni d'uso</h2>
    <p>Prima di continuare, leggi e accetta le condizioni d'uso della bacheca.</p>
    <form data-g="termini">
      ${casellaTermini()}
      <div class="err" id="pErr"></div>
      <div class="row">
        <button type="button" class="btn ghost" data-g="logout">Esci</button>
        <button class="btn">Continua</button>
      </div>
    </form>`;
  mostra("gate");
}

$("#gate").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("button[data-g]");
  if (!b) return;
  if (b.dataset.g === "logout") await esci();
});

// Data di nascita: con due cifre nel giorno o nel mese si passa al campo dopo.
$("#gate").addEventListener("input", (e) => {
  const campo = e.target as HTMLInputElement;
  const dopo = { pGiorno: "#pMese", pMese: "#pAnno" }[campo.id];
  if (dopo && campo.value.length === 2) $<HTMLInputElement>(dopo).focus();
});

$("#gate").addEventListener("submit", async (e) => {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  const btn = f.querySelector<HTMLButtonElement>("button:not([type=button])")!;
  btn.disabled = true;
  if ((f.dataset.g === "profilo" || f.dataset.g === "termini") && !$<HTMLInputElement>("#pTermini").checked) {
    $("#pErr").textContent = "Per continuare devi accettare le condizioni d'uso.";
    btn.disabled = false;
    return;
  }
  if (f.dataset.g === "accesso") {
    const password = $<HTMLInputElement>("#pPassword").value;
    const { data, error } = await supabase.auth.signInWithPassword({ email: $<HTMLInputElement>("#pEmail").value.trim(), password });
    if (error) {
      const rifiutato = error.status === 400 || error.status === 403;
      $("#pErr").textContent = rifiutato ? ACCESSO_NON_RIUSCITO : "Non riesco a raggiungere la bacheca. Riprova più tardi.";
      btn.disabled = false;
      return;
    }
    notice("");
    impostaUtente(data.user);
    await dopoAccesso(password);
    btn.disabled = false;
  }
  if (f.dataset.g === "password") {
    if (await cambiaPassword(f)) await dopoAccesso();
    btn.disabled = false;
  }
  if (f.dataset.g === "profilo") {
    const nome = $<HTMLInputElement>("#pNome").value.trim();
    const cognome = $<HTMLInputElement>("#pCognome").value.trim();
    const nascita = dataNascita(
      $<HTMLInputElement>("#pGiorno").value,
      $<HTMLInputElement>("#pMese").value,
      $<HTMLInputElement>("#pAnno").value,
    );
    if (!nascita) {
      $("#pErr").textContent = "Controlla la data di nascita: giorno, mese e anno (es. 05 / 03 / 1990).";
      btn.disabled = false;
      return;
    }
    const { error } = await supabase.rpc("completa_profilo", { p_nome: nome, p_cognome: cognome, p_data_nascita: nascita });
    if (error) { $("#pErr").textContent = messaggioErrore(error); btn.disabled = false; return; }
    await accettaTermini(btn);
  }
  if (f.dataset.g === "termini") await accettaTermini(btn);
});

/** Registra l'accettazione della versione corrente (casella già spuntata), poi riparte dal gate. */
async function accettaTermini(btn: HTMLButtonElement) {
  const { error } = await supabase.rpc("accetta_termini", { p_versione: VERSIONE_TERMINI });
  if (error) { $("#pErr").textContent = messaggioErrore(error); btn.disabled = false; return; }
  await dopoAccesso();
}

/** Smette di aggiornare la Bacheca: serve prima di uscire, o dopo la rimozione. */
function lasciaBacheca() {
  clearTimeout(ricaricaTimer);
  clearTimeout(riprendiTimer);
  nonLettiAltrove?.ferma();
  if (channel) supabase.removeChannel(channel);
  channel = null;
}

async function esci() {
  lasciaBacheca();
  await supabase.auth.signOut();
  location.reload();
}

// ───────────────────────────── Avvio

async function avvio() {
  if (!configurato) {
    notice("Manca la configurazione: installa la bacheca con <b>./bacheca installa</b>.");
    gateAccesso();
    return;
  }
  const { data } = await supabase.auth.getSession();
  supabase.auth.onAuthStateChange((ev) => { if (ev === "SIGNED_OUT" && user) location.reload(); });
  if (!data.session) { gateAccesso(); return; }
  impostaUtente(data.session.user);
  await dopoAccesso();
}

async function dopoAccesso(password = "") {
  const [{ data: p, error: errore }, { data: provvisoria, error: errorePassword }] = await Promise.all([
    supabase.from("profili").select("nome, termini_versione").eq("id", me()).maybeSingle(),
    supabase.rpc("password_da_cambiare"),
  ]);
  if (errore || errorePassword) { notice("Non riesco a raggiungere la bacheca. Riprova più tardi."); return; }
  if (provvisoria === null) { await sonoStatoRimosso(); return; }
  if (provvisoria) { gatePassword(password); return; }
  if (!p) { gateProfilo(); return; }
  if (deveAccettareTermini(p)) { gateTermini(); return; }
  mioNome = p.nome;
  const { data: s, error } = await supabase.from("scuola").select("nome").maybeSingle();
  if (error) { notice("Non riesco a raggiungere la bacheca. Riprova più tardi."); return; }
  if (!s) notice("La Scuola non è ancora configurata: avvisa chi gestisce la bacheca.");
  nomeScuola = s?.nome ?? "La tua Scuola";
  $("#me").textContent = `Ciao, ${mioNome}!`;
  mostra("board");
  registraUtilizzo();
  $("#list").innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Carico…</b></div>';
  await ricarica();
  if (user) sottoscrivi(); // null se nel frattempo risulto rimosso
}

// Chi non apre la bacheca per 12 mesi perde l'account. Conta anche tornare su una pagina rimasta aperta.
let usataIl = "";
function registraUtilizzo() {
  const oggi = new Date().toDateString();
  if (usataIl === oggi) return;
  usataIl = oggi;
  void supabase.rpc("registra_utilizzo").then(({ error }) => { if (error) usataIl = ""; });
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && user && !$("#board").hidden) registraUtilizzo();
});

/** Un Referente mi ha rimosso: il mio account non c'è più, resta solo la sessione in questo browser. */
async function sonoStatoRimosso() {
  lasciaBacheca();
  chiudiDettagli();
  chiudiAdesioni();
  chiudiCondivisione();
  chiudiDaVedere();
  chiudiAltrove();
  chiudiPersone();
  chiudiPassword();
  document.querySelectorAll(".sheetBg.open").forEach((x) => x.classList.remove("open"));
  impostaUtente(null); // l'uscita qui sotto non deve ricaricare la pagina: si perderebbe l'avviso
  await supabase.auth.signOut({ scope: "local" });
  $("#me").textContent = "";
  notice("Non fai più parte della bacheca della Scuola. Il tuo account è stato eliminato. Se ti ha rimosso un Referente, rivolgiti a lui per rientrare.");
  gateAccesso();
}

const leggiScuoleFederazione = () => supabase.from("scuole_federazione").select("id, nome, stato, questa").order("nome");

/** Ricarica Annunci e Membri della Scuola, e le Copie delle altre. true se la Bacheca ora è aggiornata. */
async function ricarica(): Promise<boolean> {
  const [a, m, s, c, st, x, e, sg] = await Promise.all([
    supabase.from("annunci").select("*, adesioni(id, utente_id, persona_id), condivisioni(id, stato, chiesta_il, decisa_da, decisa_il, motivo)")
      .in("stato", ["aperto", "concluso"]).order("created_at", { ascending: false }),
    supabase.from("profili").select("id, nome, cognome, personale, referente").order("created_at"),
    leggiScuoleFederazione(),
    supabase.from("copie")
      .select("scuola_id, id, tipo, titolo, testo, luogo, quando, autore, personale, adesioni, proposta_id, nascosta")
      .order("arrivata_il", { ascending: false }).order("id"),
    supabase.rpc("stato_scambi"),
    supabase.from("adesioni_altrove").select("id, utente_id, scuola_id, annuncio_id, tipo, proposta_id, stato, aderito_il, tolta_da_referente, vista"),
    supabase.rpc("aderenti_da_fuori"),
    supabase.from("segnalazioni").select(COLONNE_SEGNALAZIONI).order("id"),
  ]);
  if (a.error || m.error) {
    $("#list").innerHTML = '<div class="empty" style="grid-column:1/-1"><b>Bacheca non raggiungibile</b>Riprova più tardi.</div>';
    return false;
  }
  aggiornaDati({ membri: m.data as Membro[] });
  if (!membri.some((x) => x.id === me())) {
    await sonoStatoRimosso();
    return false;
  }
  // Se le altre letture non riescono, la bacheca della Scuola funziona lo stesso con i dati di prima.
  aggiornaDati({
    annunci: a.data as Annuncio[],
    scuoleFederazione: (s.data ?? undefined) as ScuolaFederazione[] | undefined,
    copie: (c.data ?? undefined) as Copia[] | undefined,
    statoScambi: (st.data ?? undefined) as StatoScambi | undefined,
    adesioni: (x.data ?? undefined) as AdesioneAltrove[] | undefined,
    esterni: (e.data ?? undefined) as PersonaDaFuori[] | undefined,
    segnalazioni: (sg.data ?? undefined) as unknown as Segnalazione[] | undefined,
  });
  render();
  caricaNonLetti();
  if (!nonLettiAltrove) avviaNonLettiAltrovePerLaBacheca();
  aggiornaAdesioni();
  aggiornaCondivisione();
  aggiornaDaVedere();
  if (mieAperte()) renderMie();
  aggiornaAltrove();
  aggiornaNascondiCopia();
  if ($("#scuolaBg").classList.contains("open")) renderScuola();
  // Dettagli aperti (non in modifica): mostrano i dati nuovi, o si chiudono se la Proposta non c'è più.
  if (detTarget && $("#detBg").classList.contains("open") && !inModificaDettagli()) apriDettagli(detTarget);
  return true;
}

let ricaricaTimer = 0;
function ricaricaPresto() {
  clearTimeout(ricaricaTimer);
  ricaricaTimer = window.setTimeout(ricarica, 250);
}

function sottoscrivi() {
  if (channel) supabase.removeChannel(channel);
  const questo = supabase
    .channel("bacheca")
    .on("postgres_changes", { event: "*", schema: "public", table: "annunci" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "profili" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "adesioni" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "condivisioni" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "copie" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "adesioni_altrove" }, ricaricaPresto)
    .on("postgres_changes", { event: "*", schema: "public", table: "segnalazioni" }, ricaricaPresto)
    .on("postgres_changes", { event: "INSERT", schema: "public", table: "messaggi" }, caricaNonLettiPresto);
  channel = questo;
  questo.subscribe((stato) => {
    if (questo !== channel) return; // un canale vecchio che si chiude
    if (stato === "CHANNEL_ERROR" || stato === "TIMED_OUT") riprendiTra(10_000);
  });
}

/** Dopo una pausa o un errore del canale: rilegge tutto (si perdono i cambiamenti di quel tempo) e si riabbona. */
async function riprendi() {
  clearTimeout(riprendiTimer);
  if (!user || !channel) return; // fuori dalla Bacheca, o non ancora dentro
  if (await ricarica()) sottoscrivi();
}
let riprendiTimer = 0;
const riprendiTra = (ms: number) => { clearTimeout(riprendiTimer); riprendiTimer = window.setTimeout(riprendi, ms); };
dopoUnaPausa(() => void riprendi());

// ───────────────────────────── Bacheca

function render() {
  if (tab === "altre" && statoScambi === "fuori") tab = "proposta";
  const k = tab === "concluso" ? CONCLUSI : tab === "altre" ? ALTRE : KINDS[tab];
  const solaLettura = senzaReferenti(membri);
  $("#solaLettura").hidden = !solaLettura;
  $("#solaLettura").innerHTML = solaLettura ? AVVISO_SOLA_LETTURA : "";
  $("#addBtn").style.visibility = solaLettura ? "hidden" : ""; // il posto resta, o le schede si spostano
  $("#altreBtn").hidden = statoScambi === "fuori";
  $("#altreBtn").classList.toggle("cur", tab === "altre");
  $("#altreBtn").setAttribute("aria-pressed", String(tab === "altre"));
  const tolte = avvisoTolte(adesioniAltrove);
  $("#altreTolte").textContent = $("#mieTolte").textContent = tolte;
  $("#altreTolte").hidden = $("#mieTolte").hidden = !tolte;
  $("#mieBtn").hidden = tab !== "altre" || !daElencare(adesioniAltrove).length;
  $("#secTitle").textContent = k.label;
  $("#secSub").textContent = k.sub;
  document.querySelectorAll<HTMLElement>(".tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));

  const aperto = (p: Annuncio) => p.stato === "aperto";
  const counts = {
    proposta: annunci.filter((p) => p.tipo === "proposta" && aperto(p)).length,
    esperto: annunci.filter((p) => p.tipo === "esperto" && aperto(p)).length,
    materiale: annunci.filter((p) => p.tipo === "materiale" && aperto(p)).length,
    concluso: annunci.filter((p) => p.stato === "concluso").length,
  };
  $("#stats").innerHTML =
    `<span class="stat" style="background:var(--yellow)">💡 ${counts.proposta} proposte</span>` +
    `<span class="stat" style="background:var(--orange)">🧑‍🔬 ${counts.esperto} esperti cercati</span>` +
    `<span class="stat" style="background:var(--green)">🧰 ${counts.materiale} materiali</span>` +
    `<span class="stat" style="background:#fff">🏁 ${counts.concluso} conclusi</span>`;

  if (tab === "altre") {
    $("#list").innerHTML = altreScuoleHTML(copie, scuoleFederazione, query, statoScambi, adesioniAltrove, sonoReferente(),
      (c) => conversazioniMembriHTML(c, adesioniMembri, membri, me()), solaLettura)
      + (sonoReferente() && statoScambi === "attivi" ? conversazioniSenzaCopiaHTML(adesioniMembri, copie, scuoleFederazione, membri, me()) : "");
    mostraNonLettiAltrove();
    return;
  }

  let list = tab === "concluso" ? annunci.filter((p) => p.stato === "concluso") : annunci.filter((p) => p.tipo === tab && aperto(p));
  if (query) {
    const q = query.toLowerCase();
    list = list.filter((p) => `${p.titolo} ${p.testo} ${p.racconto ?? ""}`.toLowerCase().includes(q));
  }
  if (tab === "concluso") list.sort((a, b) => (b.chiuso_il ?? "").localeCompare(a.chiuso_il ?? ""));

  if (!list.length) {
    $("#list").innerHTML = `<div class="empty" style="grid-column:1/-1"><b>${query ? "Niente trovato" : "Tutto da scrivere"}</b>${query ? "Prova con un'altra parola." : esc(vuoto(k, solaLettura))}</div>`;
    return;
  }
  $("#list").innerHTML = list.map((p) => schedaHTML(p, annunci, chiLegge(), inFederazione(), foto.get(p.id) ?? [])).join("");
  mostraNonLetti();
  if (tab === "concluso") caricaFoto(list);
}

async function caricaFoto(list: Annuncio[]) {
  const mancanti = list.filter((p) => !foto.has(p.id) && !fotoInCorso.has(p.id));
  if (!mancanti.length) return;
  mancanti.forEach((p) => fotoInCorso.add(p.id));
  await Promise.all(mancanti.map(async (p) => {
    const dir = p.id;
    const { data } = await supabase.storage.from("racconti").list(dir, { sortBy: { column: "name", order: "asc" } });
    let urls: string[] = [];
    if (data?.length) {
      const { data: signed } = await supabase.storage.from("racconti").createSignedUrls(data.map((f) => `${dir}/${f.name}`), 3600);
      urls = (signed ?? []).map((s) => s.signedUrl).filter(Boolean) as string[];
    }
    foto.set(p.id, urls);
    fotoInCorso.delete(p.id);
  }));
  if (tab === "concluso") render();
}

$("#list").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  const altrove = t.closest<HTMLElement>("[data-altrove]");
  if (altrove) { apriAltrove(altrove); return; }
  const b = t.closest<HTMLElement>("[data-act]");
  if (!b) {
    // Tap sulla Proposta (non su pulsanti, link o foto): apre i Dettagli.
    const card = t.closest<HTMLElement>("[data-dettagli]");
    // Chi sta selezionando del testo non vuole aprire nulla.
    if (card && !t.closest("a, button, input, label, select, textarea") && window.getSelection()?.isCollapsed !== false)
      apriDettagli(card.dataset.dettagli!);
    return;
  }
  const id = b.dataset.id!;
  const p = annunci.find((x) => x.id === id);
  if (!p) return;
  switch (b.dataset.act) {
    case "join": {
      const mine = p.adesioni.some((a) => a.utente_id === me());
      b.setAttribute("disabled", "");
      const ok = mine
        ? await esegui(supabase.from("adesioni").delete().eq("annuncio_id", id).eq("utente_id", me()), "Fatto")
        : await esegui(supabase.from("adesioni").insert({ annuncio_id: id, utente_id: me() }), "Ci sei! 🎉");
      if (ok) await ricarica(); else b.removeAttribute("disabled");
      break;
    }
    case "done":
      doneTarget = id;
      $<HTMLTextAreaElement>("#dText").value = "";
      $<HTMLInputElement>("#dFoto").value = "";
      $("#dFotoHint").textContent = "";
      $<HTMLInputElement>("#dConferma").checked = false;
      aggiornaConferma();
      $("#dErr").textContent = "";
      $("#doneBg").classList.add("open");
      break;
    case "ok":
      if (await esegui(supabase.rpc("segna_soddisfatta", { p_annuncio: id }), "Ottimo! ✓")) await ricarica();
      break;
    case "ritira":
      if (!confermato(b)) return;
      if (await esegui(supabase.rpc("ritira_annuncio", { p_annuncio: id }), "Ritirato")) await ricarica();
      break;
    case "hide":
      if (await esegui(supabase.rpc("nascondi_annuncio", { p_annuncio: id, p_nascosto: !p.nascosto }), p.nascosto ? "Di nuovo visibile" : "Nascosto"))
        await ricarica();
      break;
    case "dettagli":
      apriDettagli(id);
      break;
    case "adesioni":
      apriAdesioni(id);
      break;
    case "condivisione":
      apriCondivisione(id);
      break;
  }
});

// ───────────────────────────── Dettagli di un Annuncio
// Proposta: Luogo e Quando + Conversazione di gruppo.
// Richiesta: le Conversazioni private delle Adesioni (Autori: una per Adesione; chi si è offerto: la sua).

let detTarget: string | null = null;
/** Sui Dettagli di una Richiesta: l'Adesione di cui è aperta la Conversazione privata. */
let detAdesione: number | null = null;

function apriDettagli(id: string) {
  const p = annunci.find((x) => x.id === id);
  if (!p || !haDettagli(p, annunci, chiLegge())) {
    // Ritirata, Nascosta o comunque non più visibile.
    if (detTarget === id) chiudiDettagli();
    return;
  }
  if (detTarget !== id) detAdesione = null;
  detTarget = id;
  $("#detTitle").textContent = p.titolo;
  $("#detBg").classList.add("open");
  if (p.tipo !== "proposta") return apriDettagliRichiesta(p);
  $("#detForm").hidden = false;
  $("#detAdesioni").hidden = true;
  $("#conv").hidden = false;
  $("#convAvviso").hidden = true;
  $("#convTitle").textContent = "💬 Conversazione";
  for (const [sel, val] of [["#detLuogo", p.luogo], ["#detQuando", p.quando]] as const) {
    $(sel).textContent = val ?? "Da definire";
    $(sel).classList.toggle("vuoto", !val);
  }
  // Luogo e Quando li cambia solo l'Autore, finché la Proposta è Aperta (regola nel DB).
  $("#detEdit").hidden = !(p.autore_id === me() && p.stato === "aperto" && !senzaReferenti(membri));
  modificaDettagli(false);
  caricaConversazione(p, { proposta_id: p.id });
}

function apriDettagliRichiesta(r: Annuncio) {
  $("#detForm").hidden = true;
  $("#detEdit").hidden = true;
  $("#detActions").hidden = false;
  const elenco = privateDi(r, annunci, chiLegge());
  const autore = r.autore_id === me() || propostaDi(r, annunci)?.autore_id === me();
  // I Referenti leggono tutte le Conversazioni private: scelgono dall'elenco come gli Autori.
  const sceglie = autore || sonoReferente();
  if (!elenco.some((a) => a.id === detAdesione)) detAdesione = !sceglie && elenco.length === 1 ? elenco[0].id : null;

  // Gli Autori scelgono con chi parlare dall'elenco delle Adesioni.
  $("#detAdesioni").hidden = !sceglie;
  if (sceglie)
    $("#detAdesioni").innerHTML = `<h4>${r.tipo === "esperto" ? "Chi si offre" : "Chi lo offre"}</h4>
      ${elenco.length ? `<div class="list">${elenco.map((a) => `
        <button type="button" class="li ${a.id === detAdesione ? "cur" : ""}" data-adesione="${a.id}">
          ${avatarAdesione(a)}<span class="grow">${nomeAdesione(a)}</span><span class="mini">💬 Conversazione ›</span>${badgeVuotoHTML({ adesione: a.id })}
        </button>`).join("")}</div>` : `<p class="hint">Ancora nessuno si è offerto.</p>`}`;
  mostraNonLetti();

  const scelta = elenco.find((a) => a.id === detAdesione);
  $("#conv").hidden = !scelta;
  if (!scelta) {
    chiudiConversazione();
    return;
  }
  $("#convTitle").innerHTML = autore
    ? `💬 Conversazione privata con ${nomeAdesione(scelta)}`
    : sceglie
      ? `💬 Conversazione privata di ${nomeAdesione(scelta)}`
      : "💬 Conversazione privata con gli Autori";
  // Con chi ha aderito da un'altra Scuola: la leggono anche i Referenti di quella.
  $("#convAvviso").textContent = AVVISO_REFERENTI;
  $("#convAvviso").hidden = scelta.persona_id === null;
  caricaConversazione(r, { adesione_id: scelta.id });
}
function modificaDettagli(on: boolean) {
  const p = annunci.find((x) => x.id === detTarget);
  for (const [sel, val] of [["#detLuogo", p?.luogo], ["#detQuando", p?.quando]] as const) {
    $(sel).hidden = on;
    const input = $<HTMLInputElement>(`${sel}In`);
    input.hidden = !on;
    input.value = val ?? "";
  }
  $("#detActions").hidden = on;
  $("#detEditActions").hidden = !on;
  $("#detErr").textContent = "";
  if (on) $("#detLuogoIn").focus();
}
function inModificaDettagli() {
  return !$("#detEditActions").hidden;
}
function chiudiDettagli() {
  $("#detBg").classList.remove("open");
  detTarget = null;
  detAdesione = null;
  chiudiConversazione();
}

// ───────────────────────────── Conversazione (nei Dettagli): di gruppo di una Proposta o privata di un'Adesione
// Chi la vede e chi ci scrive lo decide il database (puo_leggere/puo_scrivere_conversazione):
// i Dettagli si riaprono a ogni cambio della Bacheca, e con loro si ricontrolla l'accesso.

type Ancora = { proposta_id: string } | { adesione_id: number };
const chiaveAncora = (a: Ancora) => ("proposta_id" in a ? `p:${a.proposta_id}` : `a:${a.adesione_id}`);

const COLONNE_MESSAGGI = "id, autore_id, persona_id, testo, nascosto, created_at";
const CONVERSAZIONE_NON_RAGGIUNGIBILE = `<div class="vuoto">Conversazione non raggiungibile, riprova più tardi.</div>`;
const RILEGGI_OGNI_MS = 30_000;

let conv: { id: string; ancora: string; messaggi: Messaggio[]; canale: RealtimeChannel; timer: number } | null = null;
let convGiro = 0; // scarta le risposte arrivate dopo un cambio di Conversazione
let messaggiGiro = 0; // tiene solo l'ultima lettura dei Messaggi

function chiudiConversazione() {
  convGiro++;
  if (conv) {
    supabase.removeChannel(conv.canale);
    clearInterval(conv.timer);
    togliNonLetti(conv.id);
  }
  conv = null;
}

/**
 * Rilegge tutti i Messaggi della Conversazione aperta e sostituisce l'elenco.
 * Quando un Referente nasconde un Messaggio, la RLS non manda l'UPDATE a chi non lo vede più:
 * per questo si rilegge a ogni evento realtime, quando la pagina torna visibile e ogni tanto.
 * false solo se la lettura è fallita.
 */
async function rileggiMessaggi(): Promise<boolean> {
  const c = conv;
  if (!c) return true;
  const giro = ++messaggiGiro;
  const { data, error } = await supabase.from("messaggi").select(COLONNE_MESSAGGI).eq("conversazione_id", c.id).order("id");
  if (giro !== messaggiGiro || conv !== c) return true;
  if (error) return false;
  const ultimo = c.messaggi.at(-1)?.id;
  c.messaggi = data as Messaggio[];
  renderMessaggi();
  if (!ultimo || c.messaggi.at(-1)?.id !== ultimo) segnaLetta(c.id);
  return true;
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") rileggiMessaggi();
});

/** p è l'Annuncio d'ancora: la Proposta, o la Richiesta dell'Adesione. */
async function caricaConversazione(p: Annuncio, ancora: Ancora) {
  const giro = ++convGiro;
  const chiave = chiaveAncora(ancora);
  if (conv?.ancora !== chiave) {
    chiudiConversazione();
    convGiro = giro;
    $("#convList").innerHTML = `<div class="vuoto">Carico…</div>`;
    statoInvio(false, "");
  }
  const { data: c, error } = await ("proposta_id" in ancora
    ? supabase.from("conversazioni").select("id").eq("proposta_id", ancora.proposta_id)
    : supabase.from("conversazioni").select("id").eq("adesione_id", ancora.adesione_id)).maybeSingle();
  if (giro !== convGiro || detTarget !== p.id) return;
  if (error) { $("#convList").innerHTML = CONVERSAZIONE_NON_RAGGIUNGIBILE; return; }
  if (!c) {
    chiudiConversazione();
    if ("proposta_id" in ancora) {
      $("#convList").innerHTML = `<div class="vuoto">La Conversazione è riservata a chi partecipa alla Proposta e agli esperti che si sono offerti.</div>`;
      statoInvio(false, "Partecipa per leggere e scrivere i Messaggi.");
    } else {
      $("#convList").innerHTML = `<div class="vuoto">La Conversazione privata non è più disponibile.</div>`;
      statoInvio(false, "");
    }
    return;
  }
  if (!conv) {
    const id = c.id as string;
    // Nuovi Messaggi, o un Referente che ne nasconde o mostra uno.
    const canale = supabase
      .channel(`conversazione-${id}`)
      .on("postgres_changes", { event: "*", schema: "public", table: "messaggi", filter: `conversazione_id=eq.${id}` },
        () => { if (conv?.id === id) rileggiMessaggi(); })
      .subscribe();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") rileggiMessaggi();
    }, RILEGGI_OGNI_MS);
    conv = { id, ancora: chiave, messaggi: [], canale, timer };
  }
  const [letti, w] = await Promise.all([
    rileggiMessaggi(),
    supabase.rpc("puo_scrivere_conversazione", { c: conv.id }),
  ]);
  if (giro !== convGiro || !conv) return;
  if (!letti) { $("#convList").innerHTML = CONVERSAZIONE_NON_RAGGIUNGIBILE; return; }
  const motivo = motivoSolaLettura(p, w.data === true, senzaReferenti(membri));
  statoInvio(!motivo, motivo ?? "");
}

function statoInvio(attivo: boolean, nota: string) {
  $<HTMLTextAreaElement>("#convIn").disabled = !attivo;
  $<HTMLButtonElement>("#convSend").disabled = !attivo;
  $("#convNota").textContent = nota;
}

function renderMessaggi() {
  if (!conv) return;
  const box = $("#convList");
  const inFondo = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  box.innerHTML = messaggiHTML(conv.messaggi, chiLegge());
  if (inFondo) box.scrollTop = box.scrollHeight;
}

// Un Referente nasconde o mostra un Messaggio.
$("#convList").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("[data-msg]");
  const c = conv;
  if (!b || !c) return;
  const id = Number(b.dataset.msg);
  const nascosto = b.dataset.nascondi === "true";
  b.disabled = true;
  if (!(await esegui(supabase.rpc("nascondi_messaggio", { p_messaggio: id, p_nascosto: nascosto }),
    nascosto ? "Messaggio nascosto" : "Messaggio di nuovo visibile"))) { b.disabled = false; return; }
  if (conv?.id !== c.id) return;
  conv.messaggi = conv.messaggi.map((m) => (m.id === id ? { ...m, nascosto } : m));
  renderMessaggi();
});

// ───────────────────────────── Messaggi non letti (badge)
// Il database conta solo i Messaggi di altri che l'utente vede, nelle Conversazioni a cui partecipa
// (messaggi_non_letti). La Conversazione aperta nei Dettagli è letta: non conta nei badge.

interface NonLetti { conversazione_id: string; annuncio_id: string; adesione_id: number | null; non_letti: number }
let nonLetti: NonLetti[] = [];

const quantiNonLetti = (dove: DoveBadge) =>
  nonLetti
    .filter((r) => r.conversazione_id !== conv?.id && ("annuncio" in dove ? r.annuncio_id === dove.annuncio : r.adesione_id === dove.adesione))
    .reduce((n, r) => n + r.non_letti, 0);

/** Aggiorna i badge già nella pagina (schede e Dettagli), senza ridisegnarle. */
function mostraNonLetti() {
  document.querySelectorAll<HTMLElement>("[data-nonletti-annuncio], [data-nonletti-adesione]").forEach((el) => {
    const n = quantiNonLetti(el.dataset.nonlettiAnnuncio
      ? { annuncio: el.dataset.nonlettiAnnuncio }
      : { adesione: Number(el.dataset.nonlettiAdesione) });
    mostraBadge(el, n);
  });
}

let nonLettiGiro = 0; // scarta i conteggi partiti prima di una lettura più recente
async function caricaNonLetti() {
  const giro = ++nonLettiGiro;
  const { data, error } = await supabase.rpc("messaggi_non_letti");
  if (error || giro !== nonLettiGiro) return;
  nonLetti = (data ?? []) as NonLetti[];
  mostraNonLetti();
}
let nonLettiTimer = 0;
function caricaNonLettiPresto() {
  clearTimeout(nonLettiTimer);
  nonLettiTimer = window.setTimeout(caricaNonLetti, 250);
}

function togliNonLetti(id: string) {
  nonLetti = nonLetti.filter((r) => r.conversazione_id !== id);
  mostraNonLetti();
}
/** Aprire una Conversazione (o riceverci un Messaggio mentre è aperta) la segna come letta. */
async function segnaLetta(id: string) {
  const { error } = await supabase.rpc("segna_conversazione_letta", { c: id });
  if (error) return;
  nonLettiGiro++;
  togliNonLetti(id);
}

$("#convForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const c = conv;
  const input = $<HTMLTextAreaElement>("#convIn");
  const testo = input.value.trim();
  if (!c || !testo) return;
  const btn = $<HTMLButtonElement>("#convSend");
  btn.disabled = true;
  const { data, error } = await supabase.from("messaggi")
    .insert({ conversazione_id: c.id, autore_id: me(), testo })
    .select(COLONNE_MESSAGGI).single();
  btn.disabled = input.disabled;
  if (error) {
    toast(/testo_valido/.test(error.message) ? "Il Messaggio è troppo lungo (massimo 2000 caratteri)." : messaggioErrore(error));
    return;
  }
  input.value = "";
  if (conv?.id !== c.id) return;
  conv.messaggi = unisciMessaggi(conv.messaggi, [data as Messaggio]);
  const box = $("#convList");
  renderMessaggi();
  box.scrollTop = box.scrollHeight;
});
// Invio manda il Messaggio, Maiuscolo+Invio va a capo.
$("#convIn").addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $<HTMLFormElement>("#convForm").requestSubmit();
  }
});
$("#detClose").addEventListener("click", chiudiDettagli);
$("#detAdesioni").addEventListener("click", (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-adesione]");
  if (!b || !detTarget) return;
  detAdesione = Number(b.dataset.adesione);
  apriDettagli(detTarget);
});
$("#detBg").addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "detBg") chiudiDettagli(); });
$("#detEdit").addEventListener("click", () => modificaDettagli(true));
$("#detCancel").addEventListener("click", () => modificaDettagli(false));
// Esc: annulla la modifica, oppure chiude i Dettagli.
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || !$("#detBg").classList.contains("open")) return;
  e.preventDefault();
  if (inModificaDettagli()) modificaDettagli(false); else chiudiDettagli();
});
// Invio in un campo salva (il form ha #detSave come submit).
$("#detForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = detTarget;
  if (!id || !inModificaDettagli()) return;
  const btn = $<HTMLButtonElement>("#detSave");
  btn.disabled = true;
  const { error } = await supabase.rpc("modifica_luogo_quando", {
    p_annuncio: id,
    p_luogo: $<HTMLInputElement>("#detLuogoIn").value,
    p_quando: $<HTMLInputElement>("#detQuandoIn").value,
  });
  btn.disabled = false;
  if (error) { $("#detErr").textContent = messaggioErrore(error); return; }
  toast("Salvato");
  const aggiornata = await ricarica();
  if (detTarget !== id) return; // chiusi o passati ad altro nel frattempo
  // Riapre con i dati nuovi; senza dati freschi meglio chiudere che mostrare quelli vecchi.
  if (aggiornata) apriDettagli(id); else chiudiDettagli();
});

// ───────────────────────────── Nuovo Annuncio

function pickKind(k: Tipo) {
  newKind = k;
  document.querySelectorAll<HTMLElement>(".kind").forEach((b) => b.classList.toggle("sel", b.dataset.kind === k));
  $<HTMLInputElement>("#fTitle").placeholder = KINDS[k].ph;
  $("#fLqWrap").hidden = k !== "proposta";
  const proposte = annunci.filter((p) => p.tipo === "proposta" && p.stato === "aperto" && !p.nascosto);
  const richiesta = k !== "proposta" && proposte.length > 0;
  $("#fLinkWrap").hidden = !richiesta;
  if (richiesta) {
    const sel = $<HTMLSelectElement>("#fLink");
    const prima = sel.value;
    sel.innerHTML = `<option value="">Nessuna, è una richiesta a sé</option>` +
      proposte.map((p) => `<option value="${esc(p.id)}">💡 ${esc(p.titolo)}</option>`).join("");
    sel.value = proposte.some((p) => p.id === prima) ? prima : "";
  }
}
document.querySelectorAll<HTMLElement>(".kind").forEach((b) => b.addEventListener("click", () => pickKind(b.dataset.kind as Tipo)));
$("#addBtn").addEventListener("click", () => {
  pickKind(tab === "concluso" || tab === "altre" ? "proposta" : tab);
  $<HTMLSelectElement>("#fLink").value = "";
  $<HTMLInputElement>("#fTitle").value = "";
  $<HTMLTextAreaElement>("#fText").value = "";
  $<HTMLInputElement>("#fLuogo").value = "";
  $<HTMLInputElement>("#fQuando").value = "";
  $("#fErr").textContent = "";
  $("#sheetBg").classList.add("open");
  setTimeout(() => $("#fTitle").focus(), 150);
});
$("#cancel").addEventListener("click", () => $("#sheetBg").classList.remove("open"));
$("#sheetBg").addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "sheetBg") $("#sheetBg").classList.remove("open"); });
$("#form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const titolo = $<HTMLInputElement>("#fTitle").value.trim();
  const testo = $<HTMLTextAreaElement>("#fText").value.trim();
  if (!titolo) { $("#fErr").textContent = "Scrivi almeno un titolo."; return; }
  const link = !$("#fLinkWrap").hidden ? $<HTMLSelectElement>("#fLink").value || null : null;
  const submit = $<HTMLButtonElement>("#submit");
  submit.disabled = true;
  const ok = await esegui(
    supabase.from("annunci").insert(nuovoAnnuncio({
      autore_id: me(), tipo: newKind, titolo, testo, proposta_id: link,
      luogo: $<HTMLInputElement>("#fLuogo").value, quando: $<HTMLInputElement>("#fQuando").value,
    })),
    "Pubblicato! ✨",
  );
  submit.disabled = false;
  if (ok) {
    $("#sheetBg").classList.remove("open");
    tab = newKind;
    await ricarica();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
});

// ───────────────────────────── Concludere una Proposta

const nFotoScelte = () => $<HTMLInputElement>("#dFoto").files?.length ?? 0;
// La casella compare solo con almeno una foto; finché non è spuntata non si conclude.
function aggiornaConferma() {
  const n = nFotoScelte();
  $("#dConfermaBox").hidden = n === 0;
  $<HTMLButtonElement>("#dSubmit").disabled = !puoConcludere(n, $<HTMLInputElement>("#dConferma").checked);
}
$("#dFoto").addEventListener("change", () => {
  const n = nFotoScelte();
  $("#dFotoHint").textContent = !n ? "" : n > MAX_FOTO ? `Massimo ${MAX_FOTO}: useremo le prime ${MAX_FOTO}.` : `${n} foto selezionat${n > 1 ? "e" : "a"}.`;
  aggiornaConferma();
});
$("#dConferma").addEventListener("change", aggiornaConferma);
$("#dCancel").addEventListener("click", () => $("#doneBg").classList.remove("open"));
$("#doneBg").addEventListener("click", (e) => { if ((e.target as HTMLElement).id === "doneBg") $("#doneBg").classList.remove("open"); });
$("#doneForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  const id = doneTarget;
  const p = annunci.find((x) => x.id === id);
  if (!id || !p) return;
  const btn = $<HTMLButtonElement>("#dSubmit");
  const n = nFotoScelte();
  const spuntata = $<HTMLInputElement>("#dConferma").checked;
  if (!puoConcludere(n, spuntata)) {
    $("#dErr").textContent = "Spunta la conferma sulle persone nelle foto, oppure togli le foto.";
    return;
  }
  btn.disabled = true;
  const { error } = await supabase.rpc("concludi_proposta", {
    p_annuncio: id, p_racconto: $<HTMLTextAreaElement>("#dText").value.trim(), p_foto_confermate: n > 0 && spuntata,
  });
  if (error) { $("#dErr").textContent = messaggioErrore(error); btn.disabled = false; return; }

  const files = [...($<HTMLInputElement>("#dFoto").files ?? [])].slice(0, MAX_FOTO);
  let falliti = 0;
  for (const [i, f] of files.entries()) {
    btn.textContent = `Carico foto ${i + 1}/${files.length}…`;
    try {
      const blob = await preparaFoto(f);
      const { error: upErr } = await supabase.storage.from("racconti")
        .upload(`${p.id}/${Date.now()}-${i}.webp`, blob, { contentType: "image/webp" });
      if (upErr) falliti++;
    } catch { falliti++; }
  }
  btn.disabled = false;
  btn.textContent = "Concludi";
  toast(falliti ? `Concluso, ma ${falliti} foto non sono state caricate` : "Complimenti! 🏁");
  foto.delete(id);
  $("#doneBg").classList.remove("open");
  tab = "concluso";
  await ricarica();
});

// ───────────────────────────── Scuola e account

let controlloScuole: ControlloScuole = [];
const mostraScuoleFederazione = () =>
  void ($("#scuoleFederazione").innerHTML = scuoleFederazioneHTML(scuoleFederazione, controlloScuole, statoScambi));

/** Nel foglio della Scuola l'elenco serve solo ai Referenti. Se non si riesce a leggerlo resta quello di prima. */
async function caricaScuoleFederazione() {
  if (!sonoReferente()) return;
  const [{ data }, { data: stato }] = await Promise.all([leggiScuoleFederazione(), supabase.rpc("stato_scambi")]);
  if (!data || !stato) return;
  aggiornaDati({ scuoleFederazione: data as ScuolaFederazione[], statoScambi: stato as StatoScambi });
  const daControllare = statoScambi === "attivi" && scuoleFederazione.some((s) => !s.questa && s.stato === "ammessa");
  controlloScuole = daControllare ? "in_corso" : [];
  mostraScuoleFederazione();
  if (!daControllare) return;
  controlloScuole = (await chiediAlServer<EsitoScuola[]>("scuole_raggiungibili")) ?? "non_riuscito";
  mostraScuoleFederazione();
}

const renderScuola = () => void ($("#scuolaSheet").innerHTML = scuolaHTML(
  nomeScuola, chiLegge(), scuoleFederazioneHTML(scuoleFederazione, controlloScuole, statoScambi)));

$("#scuolaBtn").addEventListener("click", () => {
  renderScuola();
  $("#scuolaBg").classList.add("open");
  caricaScuoleFederazione();
});
$("#scuolaBg").addEventListener("click", async (e) => {
  const t = e.target as HTMLElement;
  if (t.id === "scuolaBg") { $("#scuolaBg").classList.remove("open"); return; }
  const b = t.closest<HTMLElement>("[data-c]");
  if (!b) return;
  const id = b.dataset.id!;
  switch (b.dataset.c) {
    case "close":
      $("#scuolaBg").classList.remove("open");
      break;
    case "personale":
    case "studente": {
      const si = b.dataset.c === "personale";
      if (await esegui(supabase.rpc("imposta_personale", { p_utente: id, p_personale: si }), si ? "Ora è Personale" : "Non è più Personale"))
        await ricarica();
      break;
    }
    case "promote":
      if (await esegui(supabase.rpc("nomina_referente", { p_utente: id }), "Ora è Referente")) await ricarica();
      break;
    case "lascia":
      if (!confermato(b)) return;
      if (await esegui(supabase.rpc("lascia_incarico"), "Non sei più Referente")) await ricarica();
      break;
    case "remove":
      if (!confermato(b)) return;
      if (await esegui(supabase.rpc("rimuovi_membro", { p_utente: id }), "Rimosso dalla bacheca")) await ricarica();
      break;
    case "persone":
      await apriPersone();
      break;
    case "password":
      apriPassword();
      break;
    case "logout":
      await esci();
      break;
    case "delete":
      if (!confermato(b)) return;
      if (await esegui(supabase.rpc("elimina_account"))) await esci();
      break;
  }
});

// ───────────────────────────── Navigazione

document.querySelectorAll<HTMLElement>(".tab").forEach((b) => b.addEventListener("click", () => {
  tab = b.dataset.tab as Tab;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}));
$("#altreBtn").addEventListener("click", () => { tab = "altre"; render(); });
$("#search").addEventListener("input", (e) => { query = (e.target as HTMLInputElement).value.trim(); render(); });

impostaRicarica(ricarica);
impostaPrivataNeiDettagli(() => detAdesione !== null);
avvio();
