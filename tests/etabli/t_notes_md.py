# P2-05 (inventaire lot 2) : notes.md dans le dossier d'un projet, depuis la copie locale de la Bibliothèque.
# Le « dossier Locus » de l'ordinateur est remplacé par le dossier privé du navigateur (OPFS).
import sys, os, json
ICI = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ICI)
exec(open(os.path.join(ICI, 't_etape3.py')).read().split("err = []")[0])
err = []
P = 'Projets/Parkour/Compétition SPL'
def n(i, p, o, t, **k): d = dict(id=i, p=p, o=o, t=t); d.update(k); return ('n:' + i, json.dumps(d))
cache = dict([n('a', 'p:p1', 1, 'Plan', d='Deux runs\nun sûr'), n('b', 'a', 1, 'Run 1', x=True), n('c', 'a', 2, 'Run 2'),
              n('z', 'p:p1', 2, 'Archivée', a='2026-12-01'), n('y', 'p:p2', 1, 'Autre projet')])
LIRE = """async () => { const r = await navigator.storage.getDirectory(); let d = r; for (const m of %s.split('/')) d = await d.getDirectoryHandle(m, {create: true});
  try { return await (await (await d.getFileHandle('notes.md')).getFile()).text(); } catch (e) { return null; } }"""
with sync_playwright() as pw:
    serve()
    b = Base(); donnees(b)
    p1 = b.get('rows', 'p:p1'); p1['dossier'] = P; b.put('rows', 'p:p1', p1)
    br, ctx = contexte(pw, b, profil={'style': 'village', 'le': '2026-11-27T00:00:00Z'},
                       local={'biblio-cache-' + UID: json.dumps({'prev': cache})})
    # le dossier privé du navigateur (OPFS) sert de dossier Locus (Dossier.utiliser, dès que le module est chargé)
    ctx.add_init_script("""(() => { let D; Object.defineProperty(window, 'Dossier', { configurable: true, get() { return D; },
      set(v) { D = v; window.__dossierPret = navigator.storage.getDirectory().then((h) => v.utiliser(h)); } }); })();""")
    pg = ctx.new_page(); pg.on('pageerror', lambda e: err.append(str(e))); pg.on('crash', lambda: print('CRASH')); pg.on('console', lambda m: print('C', m.text[:200]) if m.type == 'error' else None)
    pg.goto('http://localhost:8765/etabli/'); pg.wait_for_timeout(4000)
    pg.reload(); pg.wait_for_timeout(4000)
    SYNC = "async () => { await window.__dossierPret; Dossier.utiliser(await navigator.storage.getDirectory()); document.dispatchEvent(new Event('visibilitychange')); }"
    md = None
    for _ in range(10):
        pg.evaluate(SYNC); pg.wait_for_timeout(1000); md = pg.evaluate(LIRE % json.dumps(P))
        if md: break
    print(md)
    if not md: print('ÉTAT', pg.evaluate("async()=>[await Dossier.etat(), localStorage.getItem('biblio-cache-%s')?1:0, JSON.parse(localStorage.getItem('etabli-cache-%s')||'{}').prev?.['p:p1']?.slice(0,300)]" % (UID, UID)))
    assert md and md.startswith('# 🏆 Compétition SPL') and 'Copie des notes de Locus' in md, md
    assert '- Plan\n  Deux runs\n  un sûr\n  - [x] Run 1\n  - Run 2\n' in md and 'Archivée' not in md and 'Autre projet' not in md, md
    # le fichier n'apparaît pas dans la liste des fichiers du projet
    pg.goto('http://localhost:8765/etabli/#p:p1'); pg.reload(); pg.wait_for_selector('.shead:has-text("Compétition SPL")', timeout=15000); pg.wait_for_timeout(1500)
    assert 'notes.md' not in pg.inner_text('.sheet'), 'listé'
    # un notes.md écrit à la main n'est pas remplacé
    pg.evaluate("""async (P) => { const r = await navigator.storage.getDirectory(); let d = r; for (const m of P.split('/')) d = await d.getDirectoryHandle(m);
      const w = await (await d.getFileHandle('notes.md')).createWritable(); await w.write('à moi'); await w.close(); }""", P)
    pg.reload(); pg.wait_for_timeout(3000); pg.evaluate(SYNC); pg.wait_for_timeout(2500)
    assert pg.evaluate(LIRE % json.dumps(P)) == 'à moi'
    br.close()
print('ERREURS JS :', err or 'aucune'); print('OK')
