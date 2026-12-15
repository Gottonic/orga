// Locus : les rappels des événements du calendrier (02.12.2026), des tâches du jour (08.12) et les demandes du baromètre (15.12).
// Fonction Supabase « rappels », appelée chaque minute par pg_cron (supabase/rappels.sql).
// À créer dans Supabase > Edge Functions > Deploy a new function > Via Editor, nom « rappels », coller ce fichier,
// puis, dans les détails de la fonction, désactiver « Verify JWT » (pg_cron envoie sa propre clé, x-locus, que la base vérifie).
// Aucun secret à coller : les clés VAPID sont celles de chaque appareil (s:push-<appareil>, comme le rappel du dimanche).
import webpush from 'npm:web-push@3.6.7';

const SB = 'https://rzcpjsffpvuvbdtqymms.supabase.co';
const CLE_PUBLIQUE = 'sb_publishable_mJNXDji0NMOmLFqo3GusGg_JBkFhJmC';
const MOIS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.'];
const JOURS = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];

type Abo = { sub: unknown; pub: string; priv: string; appareil: string };
type Du = { user_id: string; ev_id: string; quand: string; avant: number; titre: string; type: string; lieu: string | null; jour: string; debut: string | null; moment: string | null; abonnements: Abo[] };

type Demande = { user_id: string; jour: string; rang: number; heure: string; abonnements: Abo[] };

const rpc = (nom: string, corps: unknown) => fetch(`${SB}/rest/v1/rpc/${nom}`, {
  method: 'POST', headers: { apikey: CLE_PUBLIQUE, 'Content-Type': 'application/json' }, body: JSON.stringify(corps),
});
function dans(m: number): string {
  if (m <= 0) return 'Maintenant';
  if (m % 1440 === 0) return m === 1440 ? 'Demain' : `Dans ${m / 1440} jours`;
  if (m % 60 === 0) return `Dans ${m / 60} h`;
  return m > 60 ? `Dans ${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}` : `Dans ${m} min`;
}
function quandL(d: Du): string {
  const x = new Date(d.jour + 'T12:00:00'), j = `${JOURS[x.getDay()]} ${x.getDate()} ${MOIS[x.getMonth()]}`;
  const h = d.debut ? d.debut.replace(/^0/, '') : d.moment === 'matin' ? 'le matin' : d.moment === 'aprem' ? "l'après-midi" : 'toute la journée';
  return `${j} · ${h}`;
}

async function envoyer(L: Abo[], msg: string): Promise<number> {
  let n = 0;
  for (const a of L || []) {
    try {
      // deno-lint-ignore no-explicit-any
      await webpush.sendNotification(a.sub as any, msg, { TTL: 3600, urgency: 'high',
        vapidDetails: { subject: 'https://gottonic.github.io/orga/', publicKey: a.pub, privateKey: a.priv } });
      n++;
    } catch (e) { console.log(`${a.appareil} : ${(e as { statusCode?: number }).statusCode ?? ''} ${(e as Error).message}`); }
  }
  return n;
}
/* Le baromètre (15.12, supabase/barometre.sql) : à part et après les rappels, pour qu'une erreur ici ne les touche jamais.
   Une seule étiquette (tag) : une nouvelle demande remplace la précédente à l'écran, l'app garde la pile. */
async function barometre(cle: string): Promise<number> {
  try {
    const r = await rpc('barometre_dus', { cle });
    if (!r.ok) { console.log('baromètre : ' + (await r.text())); return 0; }
    const L = (await r.json()) as Demande[]; if (!L || !L.length) return 0;
    /* noté avant l'envoi : l'app ne voit une demande qu'une fois notée, et on peut toucher la notification aussitôt */
    const m = await rpc('barometre_marquer', { cle, liste: L.map((d) => ({ user_id: d.user_id, jour: d.jour, rang: d.rang })) });
    if (!m.ok) { console.log('baromètre : ' + (await m.text())); return 0; }
    for (const d of L) {
      await envoyer(d.abonnements, JSON.stringify({ title: `Demande de ${d.heure}`, body: 'Comment ça va, là, maintenant ?',
        url: `barometre/?demande=${d.jour}-${d.rang}`, tag: 'barometre', icon: 'barometre/icons/icon-192.png', vibrate: [300, 150, 300, 150, 300] }));
    }
    return L.length;
  } catch (e) { console.log('baromètre : ' + (e as Error).message); return 0; }
}

Deno.serve(async (req) => {
  const cle = req.headers.get('x-locus') ?? '';
  if (!cle) return new Response('clé manquante', { status: 401 });
  const r = await rpc('locus_rappels_dus', { cle });
  if (!r.ok) return new Response('clé refusée ou base pas prête : ' + (await r.text()), { status: 403 });
  const L = (await r.json()) as Du[];
  const faits: { user_id: string; ev_id: string; quand: string }[] = [];
  let envoyes = 0;
  for (const d of L || []) {
    /* 08.12 (P-01) : les tâches du jour arrivent groupées (type « taches », la liste dans « lieu ») */
    const corps = d.type === 'taches' ? (d.lieu || '') : [dans(d.avant), quandL(d), d.lieu].filter(Boolean).join(' · ');
    const msg = JSON.stringify({ title: d.titre || 'Rappel', body: corps,
      url: `calendrier/?jour=${d.jour}&vue=journee`, tag: `rappel-${d.ev_id}-${d.avant}` });
    envoyes += await envoyer(d.abonnements, msg);
    /* noté même si un appareil n'a pas répondu : pas de rappel répété chaque minute */
    faits.push({ user_id: d.user_id, ev_id: d.ev_id, quand: d.quand });
  }
  if (faits.length) await rpc('locus_rappels_marquer', { cle, liste: faits });
  const demandes = await barometre(cle);
  return new Response(JSON.stringify({ rappels: faits.length, notifications: envoyes, barometre: demandes }), { headers: { 'Content-Type': 'application/json' } });
});
