// Locus : les liens des fichiers de l'album (10.12.2026). Fonction Supabase « album ».
// Les photos et vidéos sont chez Infomaniak (Object Storage, compatible S3, bucket privé). Cette fonction vérifie qui appelle
// (album_droit() dans la base : la personne qui prépare l'album, ou l'autre à partir de la date d'ouverture), puis donne
// des liens présignés de courte durée : PUT pour envoyer un fichier, GET (1 h) pour le regarder.
// À créer dans Supabase > Edge Functions > Deploy a new function > Via Editor, nom « album », coller ce fichier, puis,
// dans les détails de la fonction, désactiver « Verify JWT » (la fonction vérifie elle-même la session par la base).
// Secrets (Edge Functions > Secrets), jamais dans le code : COMMUN_S3_ENDPOINT, COMMUN_S3_REGION, COMMUN_S3_BUCKET,
// COMMUN_S3_CLE, COMMUN_S3_SECRET.
//
// Demandes (POST, JSON) :
//   { action: 'liens', cles: [clé…] }              → { liens: {clé: url GET} }           (1 h)
//   { action: 'envoi', cles: [clé…] }              → { liens: {clé: url PUT} }           (1 h pour commencer l'envoi)
//   { action: 'cors' }        (proprio seulement)  → pose la règle CORS du bucket, puis la relit
//   { action: 'cors-voir' }   (proprio seulement)  → la règle CORS actuelle
//   { action: 'place' }                            → { octets, fichiers } : la place prise dans le bucket (tout compris)
import { createHash, createHmac } from 'node:crypto';

const SB = 'https://rzcpjsffpvuvbdtqymms.supabase.co';
const CLE_PUBLIQUE = 'sb_publishable_mJNXDji0NMOmLFqo3GusGg_JBkFhJmC';
const ORIGINES = ['https://gottonic.github.io', 'http://localhost:8765'];
/* s/<souvenir>/<fichier>  ou  essai/<fichier> (test de la lecture vidéo, proprio) */
const CLE_OK = /^(s\/[A-Za-z0-9_-]{4,40}|essai)\/[A-Za-z0-9_-]{1,60}(\.[a-z0-9]{1,5})?$/;

/* ---------- signature AWS v4 (S3), sans bibliothèque ---------- */
const sha256 = (d: string | Uint8Array) => createHash('sha256').update(d).digest('hex');
const hmac = (k: string | Uint8Array, d: string) => createHmac('sha256', k).update(d).digest();
const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => '%' + c.charCodeAt(0).toString(16).toUpperCase());
const chemin = (p: string) => p.split('/').map(enc).join('/');
function cleSignature(secret: string, jour: string, region: string) {
  return hmac(hmac(hmac(hmac('AWS4' + secret, jour), region), 's3'), 'aws4_request');
}
export type Conf = { endpoint: string; region: string; bucket: string; cle: string; secret: string };

/** Lien présigné (signature dans l'adresse). `virtuel` : bucket dans le nom d'hôte (pour le test de référence d'AWS). */
export function presigner(c: Conf, methode: string, cle: string, expire: number, quand = new Date(), virtuel = false): string {
  const u = new URL(c.endpoint);
  const hote = virtuel ? `${c.bucket}.${u.host}` : u.host;
  const uri = virtuel ? '/' + chemin(cle) : `/${enc(c.bucket)}/${chemin(cle)}`;
  const amz = quand.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), jour = amz.slice(0, 8);
  const portee = `${jour}/${c.region}/s3/aws4_request`;
  const q: [string, string][] = [
    ['X-Amz-Algorithm', 'AWS4-HMAC-SHA256'], ['X-Amz-Credential', `${c.cle}/${portee}`], ['X-Amz-Date', amz],
    ['X-Amz-Expires', String(expire)], ['X-Amz-SignedHeaders', 'host']];
  const qs = q.map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join('&');
  const canon = [methode, uri, qs, `host:${hote}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n');
  const aSigner = ['AWS4-HMAC-SHA256', amz, portee, sha256(canon)].join('\n');
  const sig = createHmac('sha256', cleSignature(c.secret, jour, c.region)).update(aSigner).digest('hex');
  return `${u.protocol}//${hote}${uri}?${qs}&X-Amz-Signature=${sig}`;
}

/** Requête signée dans les en-têtes, sur le bucket lui-même (?cors, ou la liste des fichiers : {'list-type': '2', …}). */
export async function requeteBucket(c: Conf, methode: string, sous: string | Record<string, string>, corps = '', quand = new Date(), virtuel = false, envoyer = fetch) {
  const u = new URL(c.endpoint), hote = virtuel ? `${c.bucket}.${u.host}` : u.host, uri = virtuel ? '/' : `/${enc(c.bucket)}`;
  const amz = quand.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, ''), jour = amz.slice(0, 8);
  const portee = `${jour}/${c.region}/s3/aws4_request`, h = sha256(corps);
  const en: Record<string, string> = { host: hote, 'x-amz-content-sha256': h, 'x-amz-date': amz };
  if (corps) { en['content-md5'] = createHash('md5').update(corps).digest('base64'); en['content-type'] = 'application/xml'; }
  const noms = Object.keys(en).sort();
  const qs = typeof sous === 'string' ? `${enc(sous)}=` : Object.entries(sous).map(([k, v]) => `${enc(k)}=${enc(v)}`).sort().join('&');
  const canon = [methode, uri, qs, noms.map((k) => `${k}:${en[k]}\n`).join(''), noms.join(';'), h].join('\n');
  const aSigner = ['AWS4-HMAC-SHA256', amz, portee, sha256(canon)].join('\n');
  const sig = createHmac('sha256', cleSignature(c.secret, jour, c.region)).update(aSigner).digest('hex');
  const auth = `AWS4-HMAC-SHA256 Credential=${c.cle}/${portee}, SignedHeaders=${noms.join(';')}, Signature=${sig}`;
  const headers: Record<string, string> = { Authorization: auth };
  for (const k of noms) if (k !== 'host') headers[k] = en[k];
  return envoyer(`${u.protocol}//${hote}${uri}?${typeof sous === 'string' ? sous : qs}`, { method: methode, headers, body: corps || undefined });
}

export function regleCors(origines = ORIGINES): string {
  return '<?xml version="1.0" encoding="UTF-8"?><CORSConfiguration><CORSRule>'
    + origines.map((o) => `<AllowedOrigin>${o}</AllowedOrigin>`).join('')
    + ['GET', 'HEAD', 'PUT'].map((m) => `<AllowedMethod>${m}</AllowedMethod>`).join('')
    + '<AllowedHeader>*</AllowedHeader>'
    + ['ETag', 'Content-Length', 'Content-Range', 'Accept-Ranges', 'Content-Type'].map((h) => `<ExposeHeader>${h}</ExposeHeader>`).join('')
    + '<MaxAgeSeconds>3600</MaxAgeSeconds></CORSRule></CORSConfiguration>';
}

/* ---------- la fonction ---------- */
const CORS_FN = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const rep = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...CORS_FN, 'Content-Type': 'application/json' } });

if (typeof Deno !== 'undefined') Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_FN });
  if (req.method !== 'POST') return rep({ erreur: 'POST seulement' }, 405);
  const auth = req.headers.get('Authorization') ?? '';
  if (!/^Bearer .+/.test(auth)) return rep({ erreur: 'pas connecté' }, 401);
  /* qui appelle, et a-t-il le droit maintenant ? La base décide (date d'ouverture comprise). */
  const d = await fetch(`${SB}/rest/v1/rpc/album_droit`, { method: 'POST', headers: { apikey: CLE_PUBLIQUE, Authorization: auth, 'Content-Type': 'application/json' }, body: '{}' });
  if (!d.ok) return rep({ erreur: 'session refusée' }, 401);
  const droit = await d.json() as { proprio?: boolean; moi?: string } | null;
  if (!droit || !droit.moi) return rep({ erreur: 'pas permis' }, 403);

  const env = (k: string) => Deno.env.get(k) ?? '';
  const c: Conf = { endpoint: env('COMMUN_S3_ENDPOINT'), region: env('COMMUN_S3_REGION'), bucket: env('COMMUN_S3_BUCKET'), cle: env('COMMUN_S3_CLE'), secret: env('COMMUN_S3_SECRET') };
  if (!c.endpoint || !c.region || !c.bucket || !c.cle || !c.secret) return rep({ erreur: 'secrets COMMUN_S3_… manquants dans Supabase' }, 500);

  let corps: { action?: string; cles?: unknown };
  try { corps = await req.json(); } catch { return rep({ erreur: 'demande illisible' }, 400); }
  const action = corps.action;
  if (action === 'liens' || action === 'envoi') {
    const cles = Array.isArray(corps.cles) ? corps.cles.filter((k): k is string => typeof k === 'string') : [];
    if (!cles.length || cles.length > 500) return rep({ erreur: 'clés manquantes (500 au plus)' }, 400);
    const liens: Record<string, string> = {};
    for (const k of cles) {
      if (!CLE_OK.test(k)) return rep({ erreur: 'clé refusée : ' + k }, 400);
      if (k.startsWith('essai/') && !droit.proprio) return rep({ erreur: 'pas permis' }, 403);
      liens[k] = presigner(c, action === 'liens' ? 'GET' : 'PUT', k, 3600);
    }
    return rep({ liens, expire: Date.now() + 3600_000 });
  }
  if (action === 'place') {
    let octets = 0, fichiers = 0, suite = '';
    for (let i = 0; i < 200; i++) {
      const q: Record<string, string> = { 'list-type': '2', 'max-keys': '1000' }; if (suite) q['continuation-token'] = suite;
      const r = await requeteBucket(c, 'GET', q); const x = await r.text();
      if (!r.ok) return rep({ erreur: `Infomaniak répond ${r.status}`, detail: x.slice(0, 300) }, 502);
      for (const m of x.matchAll(/<Size>(\d+)<\/Size>/g)) { octets += Number(m[1]); fichiers++; }
      const t = x.match(/<NextContinuationToken>([^<]+)<\/NextContinuationToken>/);
      if (!/<IsTruncated>true<\/IsTruncated>/.test(x) || !t) break; suite = t[1].replace(/&amp;/g, '&');
    }
    return rep({ octets, fichiers, le: new Date().toISOString() });
  }
  if (action === 'cors' || action === 'cors-voir') {
    if (!droit.proprio) return rep({ erreur: 'pas permis' }, 403);
    if (action === 'cors') {
      const r = await requeteBucket(c, 'PUT', 'cors', regleCors());
      if (!r.ok) return rep({ erreur: `Infomaniak a refusé la règle (${r.status})`, detail: (await r.text()).slice(0, 600) }, 502);
    }
    const v = await requeteBucket(c, 'GET', 'cors');
    return rep({ ok: v.ok, statut: v.status, regle: (await v.text()).slice(0, 2000) });
  }
  return rep({ erreur: 'action inconnue' }, 400);
});
