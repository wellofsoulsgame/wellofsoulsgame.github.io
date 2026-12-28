'use strict';
// Tresc strony gry: odczyt tekstow i zdjec z index.html oraz wpisanie zmian. Uzywa tego panel i podglad w panelu.
const Tresc = (() => {
  const JEZYKI = ['en', 'pl'], TLO = 'img/studnia.jpg';
  const gladki = s => s.replace(/\s+/g, ' ').trim();
  const wJezyku = (e, j) => e.querySelector(`[data-lang="${j}"]`);
  const oba = e => Object.fromEntries(JEZYKI.map(j => [j, gladki(wJezyku(e, j)?.textContent || '')]));
  const dobre = s => /^(img\/[\w.-]+|data:image\/(jpeg|png|webp|gif);base64,[A-Za-z0-9+/=]+)$/.test(s);

  function odczytaj(dok) {
    const t = { pola: {}, cechy: [], galeria: [], tlo: TLO };
    dok.querySelectorAll('[data-t]').forEach(e => { t.pola[e.dataset.t] = oba(e); });
    dok.querySelectorAll('.cecha').forEach(e => {
      t.cechy.push({ tytul: oba(e.querySelector('h3')), tekst: Object.fromEntries(JEZYKI.map(j => [j, gladki(e.querySelector(`p[data-lang="${j}"]`)?.textContent || '')])) });
    });
    dok.querySelectorAll('.galeria figure').forEach(e => { t.galeria.push({ src: e.querySelector('img').getAttribute('src'), opis: oba(e.querySelector('figcaption')) }); });
    const wlasne = /url\(["']?(img\/[\w.-]+)["']?\)/.exec(dok.querySelector('.start')?.getAttribute('style') || '');
    if (wlasne) t.tlo = wlasne[1];
    return t;
  }

  function wstaw(dok, t) {
    const nowy = (tag, klasa) => { const e = dok.createElement(tag); if (klasa) e.className = klasa; return e; };
    const para = (rodzic, tag, tekst) => JEZYKI.forEach(j => { const x = nowy(tag); x.dataset.lang = j; x.textContent = tekst[j] || ''; rodzic.append(x); });
    dok.querySelectorAll('[data-t]').forEach(e => { const p = t.pola[e.dataset.t]; if (p) JEZYKI.forEach(j => { const x = wJezyku(e, j); if (x) x.textContent = p[j] || ''; }); });
    dok.querySelector('.cechy').replaceChildren(...t.cechy.map(c => {
      const e = nowy('div', 'cecha'), h = nowy('h3'), z = nowy('span', 'znak'); z.textContent = '✦';
      h.append(z); para(h, 'span', c.tytul); e.append(h); para(e, 'p', c.tekst); return e;
    }));
    dok.querySelector('.galeria').replaceChildren(...t.galeria.filter(g => dobre(g.src)).map(g => {
      const f = nowy('figure'), o = nowy('img'), p = nowy('figcaption');
      o.setAttribute('src', g.src); o.setAttribute('alt', g.opis.en || g.opis.pl || ''); o.setAttribute('loading', 'lazy');
      para(p, 'span', g.opis); f.append(o, p); return f;
    }));
    const s = dok.querySelector('.start');
    if (dobre(t.tlo) && t.tlo !== TLO) s.setAttribute('style', `background-image: radial-gradient(ellipse at center, rgba(11,8,7,0.05) 0%, rgba(11,8,7,0.35) 55%, var(--tlo) 92%), url("${t.tlo}")`);
    else s.removeAttribute('style');
  }

  // strona otwarta jako podglad w panelu: slucha tylko wlasnego panelu, nie obcych stron
  if (window.parent !== window) {
    const zDysku = location.protocol === 'file:';
    addEventListener('message', e => {
      if (e.source !== window.parent || (!zDysku && e.origin !== location.origin)) return;
      if (e.data?.co === 'pokaz') wstaw(document, e.data.tresc);
    });
    window.parent.postMessage({ co: 'gotowa', tresc: odczytaj(document) }, zDysku ? '*' : location.origin);
  }
  return { odczytaj, wstaw };
})();
