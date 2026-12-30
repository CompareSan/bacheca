// Accesso con email e password. L'account lo crea la Scuola: qui nessuno si iscrive da solo.
import { esc } from "./html";

/** Un messaggio solo: dire quale dei due è sbagliato rivelerebbe chi ha un account. */
export const ACCESSO_NON_RIUSCITO =
  "Email o password sbagliate. Dopo molti tentativi bisogna aspettare un'ora, o chiedere una password nuova a un Referente.";

export const accessoHTML = (configurato: boolean) => `
    <div class="tagline">Un nuovo modo di essere <b>social</b></div>
    <h2>Fai rete!</h2>
    <p>Proponi un'idea, trova chi ti aiuta, chiedi i materiali che servono.</p>
    <form data-g="accesso">
      <label for="pEmail">Email</label>
      <input class="field" id="pEmail" type="email" autocomplete="username" required>
      <label for="pPassword">Password</label>
      <input class="field" id="pPassword" type="password" autocomplete="current-password" required>
      <div class="err" id="pErr" role="alert"></div>
      <button class="btn" ${configurato ? "" : "disabled"}>Entra</button>
      <p class="hint">Non hai un account, o hai dimenticato la password? Chiedi a un Referente della tua Scuola.</p>
    </form>`;

/** I campi per cambiare password. `email` serve al gestore delle password del browser. */
export const campiPasswordHTML = (email: string, etichettaAttuale: string, attuale = "") => `
      <input type="text" autocomplete="username" value="${esc(email)}" hidden>
      <label for="pAttuale">${etichettaAttuale}</label>
      <input class="field" id="pAttuale" type="password" autocomplete="current-password" required value="${esc(attuale)}">
      <label for="pNuova">Password nuova</label>
      <input class="field" id="pNuova" type="password" autocomplete="new-password" minlength="10" required>
      <p class="hint">Almeno 10 caratteri: tre o quattro parole a caso si ricordano meglio. Non usarla altrove.</p>
      <label for="pRipeti">Ripeti la password nuova</label>
      <input class="field" id="pRipeti" type="password" autocomplete="new-password" required>
      <div class="err" id="pErr" role="alert"></div>`;

/** Il primo accesso, o il primo dopo che un Referente ha dato una password nuova. */
export const passwordProvvisoriaHTML = (email: string, attuale: string) => `
    <h2>Scegli la tua password</h2>
    <p>Quella che ti hanno dato vale solo per entrare la prima volta.</p>
    <form data-g="password">
      ${campiPasswordHTML(email, "Password che ti hanno dato", attuale)}
      <div class="row">
        <button type="button" class="btn ghost" data-g="logout">Esci</button>
        <button class="btn">Continua</button>
      </div>
    </form>`;

/** I campi del nome nel profilo, già compilati con ciò che ha scritto il Referente. */
export const campiNomeHTML = ({ nome, cognome }: { nome: string; cognome: string }) => `
      <label for="pNome">Nome</label>
      <input class="field" id="pNome" maxlength="60" autocomplete="given-name" required value="${esc(nome)}">
      <label for="pCognome">Cognome</label>
      <input class="field" id="pCognome" maxlength="60" autocomplete="family-name" required value="${esc(cognome)}">
      <p class="hint">Controlla che siano giusti e nel campo corretto.</p>`;
