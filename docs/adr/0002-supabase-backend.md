---
status: amended by ADR-0005
---

# Supabase (Postgres) come backend

_Da [ADR 0005](0005-tutto-sul-server-della-scuola.md) gli stessi componenti girano sul server della Scuola, non nel cloud di Supabase._

Abbiamo scelto Supabase (Postgres, Google sign-in, row-level security, Storage per le foto dei Racconti), ospitato nella regione EU per il GDPR, al posto di Firebase/Firestore. Firebase era il passaggio più naturale dal prototipo, che usa già un'API in stile `collection().onSnapshot()`. Però le regole del dominio sono relazionali: la visibilità dipende dall'appartenenza alla Comunità, i Referenti hanno poteri per Comunità, una Richiesta si collega solo a Proposte della stessa Comunità e la chiusura di una Proposta ritira le Richieste collegate nella stessa transazione. In Postgres queste regole si esprimono come policy RLS e transazioni. Con Firestore servirebbero security rules complesse e Cloud Functions, che richiedono il piano a pagamento.
