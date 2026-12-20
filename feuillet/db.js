// Stockage sur l'appareil (IndexedDB). Rien n'est envoyé ailleurs.
// v2 : les photos brutes (src, 3-6 Mo) sont stockées à part dans "sources" pour alléger la lecture des pages.
const DB = (() => {
  let p;
  const open = () => p || (p = new Promise((ok, ko) => {
    const r = indexedDB.open('feuillet', 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      if (!d.objectStoreNames.contains('docs')) d.createObjectStore('docs', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('pages')) d.createObjectStore('pages', { keyPath: 'id' });
      if (!d.objectStoreNames.contains('sources')) d.createObjectStore('sources', { keyPath: 'id' });
    };
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ko(r.error);
  }));
  const run = async (stores, mode, f) => {
    const d = await open();
    return new Promise((ok, ko) => {
      const t = d.transaction(stores, mode), r = f(t);
      t.oncomplete = () => ok(r && r.result);
      t.onerror = t.onabort = () => ko(t.error || new Error('Stockage plein ou indisponible'));
    });
  };
  return {
    docs: () => run(['docs'], 'readonly', (t) => t.objectStore('docs').getAll()),
    doc: (id) => run(['docs'], 'readonly', (t) => t.objectStore('docs').get(id)),
    page: (id) => run(['pages'], 'readonly', (t) => t.objectStore('pages').get(id)),
    // Lecture groupée dans une seule transaction (évite les N+1 transactions séquentielles).
    pages: async (ids) => {
      if (!ids.length) return [];
      const d = await open();
      return new Promise((ok, ko) => {
        const t = d.transaction(['pages'], 'readonly'), store = t.objectStore('pages');
        const out = new Array(ids.length);
        ids.forEach((id, i) => { store.get(id).onsuccess = ({ target: { result } }) => { out[i] = result; }; });
        t.oncomplete = () => ok(out);
        t.onerror = t.onabort = () => ko(t.error || new Error('Stockage plein ou indisponible'));
      });
    },
    // Photo brute d'origine (repli sur l'ancien format v1 si pas encore déplacée dans "sources").
    source: async (id) => {
      const d = await open();
      return new Promise((ok, ko) => {
        const t = d.transaction(['sources', 'pages'], 'readonly');
        let res = null;
        t.objectStore('sources').get(id).onsuccess = ({ target: { result } }) => {
          if (result && result.src) { res = result.src; return; }
          t.objectStore('pages').get(id).onsuccess = ({ target: { result: pg } }) => { res = pg && pg.src || null; };
        };
        t.oncomplete = () => ok(res);
        t.onerror = t.onabort = () => ko(t.error || new Error('Stockage plein ou indisponible'));
      });
    },
    save: (doc, page) => {
      const hasSrc = page && page.src;
      const stores = hasSrc ? ['docs', 'pages', 'sources'] : page ? ['docs', 'pages'] : ['docs'];
      return run(stores, 'readwrite', (t) => {
        if (page) {
          if (hasSrc) {
            const { src, ...meta } = page;
            t.objectStore('sources').put({ id: page.id, src });
            t.objectStore('pages').put(meta);
          } else {
            t.objectStore('pages').put(page);
          }
        }
        t.objectStore('docs').put(doc);
      });
    },
    dropPage: (doc, id) => run(['docs', 'pages', 'sources'], 'readwrite', (t) => {
      t.objectStore('pages').delete(id);
      t.objectStore('sources').delete(id);
      t.objectStore('docs').put(doc);
    }),
    // Suppression en deux temps, pour pouvoir annuler : on oublie d'abord, on efface ensuite.
    forget: (doc) => run(['docs'], 'readwrite', (t) => t.objectStore('docs').delete(doc.id)),
    purge: (ids) => run(['pages', 'sources'], 'readwrite', (t) => {
      const pages = t.objectStore('pages'), sources = t.objectStore('sources');
      ids.forEach((i) => { pages.delete(i); sources.delete(i); });
    }),
    // Ajoute les pages validées à leur document, d'un seul bloc.
    merge: (doc, draft) => run(['docs'], 'readwrite', (t) => { t.objectStore('docs').put(doc); t.objectStore('docs').delete(draft.id); }),
    // Au démarrage : efface les pages supprimées dont l'effacement n'avait pas eu le temps de se faire.
    tidy: () => run(['docs', 'pages', 'sources'], 'readwrite', (t) => {
      t.objectStore('docs').getAll().onsuccess = ({ target: { result: docs } }) => {
        const used = new Set(docs.flatMap((d) => d.pages));
        const pages = t.objectStore('pages'), sources = t.objectStore('sources');
        pages.getAllKeys().onsuccess = ({ target: { result: keys } }) => keys.forEach((k) => { if (!used.has(k)) pages.delete(k); });
        sources.getAllKeys().onsuccess = ({ target: { result: keys } }) => keys.forEach((k) => { if (!used.has(k)) sources.delete(k); });
      };
    }),
    dropDoc: (doc) => run(['docs', 'pages', 'sources'], 'readwrite', (t) => {
      const pages = t.objectStore('pages'), sources = t.objectStore('sources');
      doc.pages.forEach((i) => { pages.delete(i); sources.delete(i); });
      t.objectStore('docs').delete(doc.id);
    }),
  };
})();
