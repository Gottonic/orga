/* Locus — les notifications d'un appareil (02.12.2026, rappels du calendrier).
   Même abonnement que le rappel du dimanche de la Bibliothèque (15.11) : chaque appareil crée ses propres clés VAPID et
   s'abonne ; l'abonnement va dans biblio_rows (s:push-<appareil>, appareil = localStorage « biblio-appareil »).
   La fonction Supabase « rappels » (supabase/functions/rappels, appelée chaque minute par pg_cron, supabase/rappels.sql)
   envoie les rappels des événements à tous les appareils abonnés.
   Usage : await LocusNotif.etat(sb)  → 'non' (navigateur sans notifications) | 'off' | 'on'
           await LocusNotif.activer(sb, uid) ; LocusNotif.essai() */
(function () {
  'use strict';
  const ok = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window && window.isSecureContext;
  const b64u = (b) => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const ub64 = (s) => { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; return Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); };
  function appareil() {
    try { let d = localStorage.getItem('biblio-appareil'); if (!d) { d = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem('biblio-appareil', d); } return d; } catch (e) { return 'x'; }
  }
  function nomAppareil() { const u = navigator.userAgent; return /iPhone|iPad/.test(u) ? 'iPhone' : /Android/.test(u) ? 'Android' : /Linux/.test(u) ? 'Ordinateur (Linux)' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows' : 'Appareil'; }
  const iso = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
  async function etat(sb) {
    if (!ok()) return 'non';
    if (Notification.permission !== 'granted') return 'off';
    try { const reg = await navigator.serviceWorker.getRegistration(); const s = reg && (await reg.pushManager.getSubscription()); if (!s) return 'off'; } catch (e) { return 'off'; }
    if (sb) { try { const { data } = await sb.from('biblio_rows').select('data,deleted').eq('key', 's:push-' + appareil()).maybeSingle(); if (!data || data.deleted || !data.data || !data.data.sub) return 'off'; } catch (e) {} }
    return 'on';
  }
  async function activer(sb, uid) {
    if (!ok()) throw new Error('ce navigateur ne sait pas recevoir de notifications (sur iPhone : installer Locus sur l’écran d’accueil)');
    const perm = await Notification.requestPermission(); if (perm !== 'granted') throw new Error('notifications refusées (autorise-les pour Locus dans les réglages du téléphone)');
    const reg = await navigator.serviceWorker.ready;
    const kp = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
    const pub = b64u(await crypto.subtle.exportKey('raw', kp.publicKey)), priv = (await crypto.subtle.exportKey('jwk', kp.privateKey)).d;
    const ancien = await reg.pushManager.getSubscription(); if (ancien) { try { await ancien.unsubscribe(); } catch (e) {} }
    let sub; try { sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: ub64(pub) }); }
    catch (e) { throw new Error('le service de notifications du téléphone ne répond pas (' + ((e && e.message) || e) + ')'); }
    const v = { sub: sub.toJSON(), pub, priv, appareil: nomAppareil(), le: iso() };
    const { error } = await sb.from('biblio_rows').upsert({ user_id: uid, key: 's:push-' + appareil(), data: v, deleted: false }, { onConflict: 'user_id,key' });
    if (error) throw error;
    return true;
  }
  async function essai() { const reg = await navigator.serviceWorker.ready; await reg.showNotification('Locus', { body: 'Les rappels arriveront comme ceci.', icon: new URL('icons/icon-192.png', reg.scope).href, tag: 'essai' }); }
  window.LocusNotif = { ok, etat, activer, essai, appareil };
})();
