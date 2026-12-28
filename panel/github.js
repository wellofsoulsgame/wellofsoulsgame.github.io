'use strict';
// Polaczenie panelu z GitHubem: logowanie haslem, odczyt i zapis plikow.
// GitHub wpuszcza panel tylko z kluczem. Klucz podaje sie raz, przy ustawianiu hasla; lezy potem na stronie
// zaszyfrowany tym haslem (panel/wejscie.json), a haslo go odszyfrowuje. Samego hasla nigdzie nie zapisujemy.
const GitHub = (() => {
  const KONTO = 'wellofsoulsgame', STRONA = 'wellofsoulsgame.github.io', PRYWATNE = 'wellofsouls-panel', GALAZ = 'main';
  const zDysku = location.protocol === 'file:';
  const schowek = n => { try { return window[n]; } catch { return null; } };
  const klucz = () => schowek('localStorage')?.getItem('wos_klucz') || schowek('sessionStorage')?.getItem('wos_klucz') || '';
  const zapomnij = () => { schowek('localStorage')?.removeItem('wos_klucz'); schowek('sessionStorage')?.removeItem('wos_klucz'); };

  function blad(status, tresc) { const b = new Error(tresc || 'GitHub ' + status); b.status = status; return b; }
  function opisBledu(b) {
    if (!('status' in b)) return 'Coś poszło nie tak: ' + b.message;
    if (b.status === 0) return 'Brak internetu – zapisane tutaj, wyślę później';
    if (b.status === 401) return 'Dostęp do GitHuba wygasł – ustaw hasło od nowa';
    if (b.status === 403 || b.status === 429) return /rate limit/i.test(b.message) ? 'GitHub prosi o chwilę przerwy – wyślę za moment' : 'Klucz nie ma prawa zapisu (Contents: Read and write)';
    if (b.status === 404) return 'Klucz nie widzi tego miejsca na GitHubie';
    return 'GitHub nie przyjął zapisu (' + b.status + ')';
  }
  async function zadanie(metoda, sciezka, cialo, uzyjKlucza) {
    let o;
    try {
      o = await fetch('https://api.github.com' + sciezka, {
        method: metoda, cache: 'no-store', body: cialo ? JSON.stringify(cialo) : undefined,
        headers: { Authorization: 'Bearer ' + (uzyjKlucza || klucz()), Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(cialo ? { 'Content-Type': 'application/json' } : {}) }
      });
    } catch { throw blad(0, 'brak polaczenia'); }
    const d = await o.json().catch(() => ({}));
    if (!o.ok) throw blad(o.status, d.message);
    return d;
  }
  const repo = (r, reszta) => `/repos/${KONTO}/${r}${reszta || ''}`;
  const plikAdres = (r, p) => repo(r, '/contents/' + p.split('/').map(encodeURIComponent).join('/'));

  function doB64(tekst) {
    const b = new TextEncoder().encode(tekst); let s = '';
    for (let i = 0; i < b.length; i += 32768) s += String.fromCharCode.apply(null, b.subarray(i, i + 32768));
    return btoa(s);
  }
  const zB64 = b64 => new TextDecoder().decode(Uint8Array.from(atob(b64), c => c.charCodeAt(0)));

  // {sha, b64} albo null, gdy pliku nie ma
  async function czytaj(r, p) {
    let d;
    try { d = await zadanie('GET', plikAdres(r, p) + '?ref=' + GALAZ); }
    catch (b) { if (b.status === 404) { await zadanie('GET', repo(r)); return null; } throw b; }   // 404 pliku, ale miejsce widac
    if (!d.content && d.size) d.content = (await zadanie('GET', repo(r, '/git/blobs/' + d.sha))).content;   // plik ponad 1 MB
    return { sha: d.sha, b64: (d.content || '').replace(/\s/g, '') };
  }
  // jeden plik; sha = wersja, ktora zastepujemy (GitHub odmowi, gdy ktos zapisal w miedzyczasie)
  async function zapisz(r, p, b64, sha, opis) {
    const d = await zadanie('PUT', plikAdres(r, p), { message: opis, content: b64, branch: GALAZ, ...(sha ? { sha } : {}) });
    return d.content.sha;
  }
  const wersja = async r => (await zadanie('GET', repo(r, '/git/ref/heads/' + GALAZ))).object.sha;
  // kilka plikow naraz jednym zapisem, tylko jesli nic sie nie zmienilo od wersji "od"
  async function zapiszRazem(r, od, pliki, opis) {
    const stary = await zadanie('GET', repo(r, '/git/commits/' + od)), tree = [];
    for (const f of pliki) tree.push({ path: f.p, mode: '100644', type: 'blob', sha: (await zadanie('POST', repo(r, '/git/blobs'), { content: f.b64, encoding: 'base64' })).sha });
    const drzewo = await zadanie('POST', repo(r, '/git/trees'), { base_tree: stary.tree.sha, tree });
    const nowy = await zadanie('POST', repo(r, '/git/commits'), { message: opis, tree: drzewo.sha, parents: [od] });
    await zadanie('PATCH', repo(r, '/git/refs/heads/' + GALAZ), { sha: nowy.sha, force: false });
    return nowy.sha;
  }

  /* ---------- logowanie ---------- */
  async function sprawdz(k) {
    let p;
    try { p = await zadanie('GET', repo(PRYWATNE), null, k); }
    catch (b) { throw b.status === 401 ? new Error('Ten klucz nie działa. Skopiuj go jeszcze raz w całości.') : b.status === 404 ? new Error(`Klucz działa, ale nie widzi miejsca „${PRYWATNE}”. Załóż je (krok 1) i zaznacz je przy tworzeniu klucza (krok 2).`) : new Error(opisBledu(b)); }
    if (!p.private) throw new Error(`Miejsce „${PRYWATNE}” jest publiczne. Zmień je na GitHubie na prywatne (Private), inaczej każdy przeczyta Twoją mapę.`);
    try { await zadanie('GET', repo(STRONA), null, k); } catch (b) { throw new Error(b.status === 404 ? 'Klucz nie widzi strony gry.' : opisBledu(b)); }
    try { await zadanie('GET', plikAdres(PRYWATNE, 'README.md'), null, k); }
    catch (b) {
      if (b.status !== 404) throw new Error(opisBledu(b));
      try { await zadanie('PUT', plikAdres(PRYWATNE, 'README.md'), { message: 'Panel Well of Souls', content: doB64('# Panel Well of Souls\n\nTu panel zapisuje mapę myśli. Nie zmieniać na publiczne.\n') }, k); }
      catch (z) { throw new Error(opisBledu(z)); }   // przy okazji sprawdza prawo zapisu
    }
  }
  const PLIK_HASLA = 'panel/wejscie.json', ILE = 1000000;   // ILE = jak dlugo liczy sie jedna proba hasla (utrudnia zgadywanie)
  const naB64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), zBajtow = t => Uint8Array.from(atob(t), c => c.charCodeAt(0));
  async function szyfr(haslo, sol, ile) {
    const h = await crypto.subtle.importKey('raw', new TextEncoder().encode(haslo.normalize('NFKC')), 'PBKDF2', false, ['deriveKey']);
    return crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: sol, iterations: ile }, h, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  }
  async function zaszyfruj(haslo, k) {
    const sol = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12));
    const dane = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await szyfr(haslo, sol, ILE), new TextEncoder().encode(k));
    return { ile: ILE, sol: naB64(sol), iv: naB64(iv), dane: naB64(dane) };
  }
  async function odszyfruj(haslo, d) {
    try { return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: zBajtow(d.iv) }, await szyfr(haslo, zBajtow(d.sol), d.ile), zBajtow(d.dane))); }
    catch { throw new Error('Złe hasło.'); }
  }
  async function plikHasla() {   // null = haslo jeszcze nieustawione
    try {
      const o = await fetch('https://api.github.com' + plikAdres(STRONA, PLIK_HASLA), { cache: 'no-store', headers: { Accept: 'application/vnd.github+json' } });
      if (o.status === 404) return null;
      if (o.ok) return JSON.parse(zB64((await o.json()).content.replace(/\s/g, '')));
    } catch {}
    try { const o = await fetch('wejscie.json', { cache: 'no-store' }); if (o.ok) return await o.json(); } catch {}
    throw new Error('Nie mogę teraz połączyć się z GitHubem. Spróbuj za chwilę.');
  }
  function slabosc(h) {
    if (h.length < 12) return 'Hasło musi mieć co najmniej 12 znaków. Najłatwiej zapamiętać kilka słów.';
    if (new Set(h.toLowerCase()).size < 6 || /1234|qwer|has[lł]o|password|well ?of ?souls|(.)\1{3}/i.test(h)) return 'To hasło łatwo zgadnąć. Wymyśl inne, na przykład kilka przypadkowych słów.';
    return '';
  }
  function logowanie(powod) {
    return new Promise(gotowe => {
      document.getElementById('logowanie')?.remove();
      const miejsce = `https://github.com/new?owner=${KONTO}&name=${PRYWATNE}&visibility=private&description=${encodeURIComponent('Mapa myśli panelu Well of Souls')}`;
      const formularz = `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent('Panel Well of Souls')}&target_name=${KONTO}&expires_in=none&contents=write`;
      const e = document.createElement('div'); e.id = 'logowanie';
      e.innerHTML = `<style>
        #logowanie { position: fixed; inset: 0; z-index: 100; overflow: auto; display: flex; padding: 16px; background: #0b0807; color: #e6dccb; font: 16px/1.5 system-ui, "Segoe UI", sans-serif; -webkit-user-select: text; user-select: text; }
        #logowanie .okno { margin: auto; width: min(460px, 100%); background: #15100d; border: 1px solid rgba(212,171,85,.35); border-radius: 14px; padding: 24px; display: grid; gap: 14px; }
        #logowanie form { display: grid; gap: 14px; } #logowanie [hidden] { display: none; }
        #logowanie h2 { margin: 0; color: #f0d58f; font-size: 22px; } #logowanie a { color: #f0d58f; } #logowanie p { margin: 0; }
        #logowanie input[type=password] { width: 100%; font: inherit; color: #fff; background: #0b0807; border: 1px solid #6b5a3a; border-radius: 8px; padding: 10px; }
        #logowanie button { font: inherit; font-weight: 700; border: 0; border-radius: 8px; padding: 11px; cursor: pointer; background: #d4ab55; color: #15100d; }
        #logowanie button:disabled { opacity: .6; } #logowanie button.cichy { background: none; color: #a99a85; font-weight: 400; padding: 4px; text-decoration: underline; }
        #logowanie .zle { color: #ff8a7a; } #logowanie li { margin-bottom: 8px; } #logowanie ol { margin: 0; padding-left: 22px; }
        #logowanie .login { position: absolute; width: 1px; height: 1px; opacity: 0; pointer-events: none; }
      </style><div class="okno"><h2>Panel Well of Souls</h2><p class="zle" role="alert" hidden></p>
        <form class="wejscie"><input class="login" autocomplete="username" value="Well of Souls" tabindex="-1" aria-hidden="true" readonly>
          <label>Hasło<input type="password" autocomplete="current-password" required></label>
          <label><input type="checkbox" checked> Pamiętaj mnie na tym urządzeniu</label><button>Zaloguj</button></form>
        <form class="ustaw" hidden><p>Ustaw swoje hasło. Te trzy kroki robisz tylko raz.</p><ol>
          <li><a href="${miejsce}" target="_blank" rel="noopener">Załóż prywatne miejsce na mapę</a>: sprawdź, że zaznaczone jest <b>Private</b>, i kliknij <b>Create repository</b>.</li>
          <li><a href="${formularz}" target="_blank" rel="noopener">Utwórz klucz</a>: w <b>Repository access</b> zaznacz <b>Only select repositories</b>, wybierz <b>${PRYWATNE}</b> i <b>${STRONA}</b>, potem kliknij <b>Generate token</b> i skopiuj klucz.</li>
          <li>Wklej klucz i wymyśl hasło.</li></ol>
          <label>Klucz z GitHuba (tylko ten jeden raz)<input class="klucz" type="password" autocomplete="off" required></label>
          <input class="login" autocomplete="username" value="Well of Souls" tabindex="-1" aria-hidden="true" readonly>
          <label>Twoje hasło<input class="h1" type="password" autocomplete="new-password" required></label>
          <label>Powtórz hasło<input class="h2" type="password" autocomplete="new-password" required></label><button>Ustaw hasło i wejdź</button></form>
        <button type="button" class="cichy zmiana" hidden></button>
        ${zDysku ? '<button type="button" class="cichy bez">Na razie bez logowania (zapis tylko na tym komputerze)</button>' : ''}</div>`;
      document.body.append(e);
      const q = w => e.querySelector(w), wejscie = q('.wejscie'), ustaw = q('.ustaw'), zmiana = q('.zmiana');
      const pokazBlad = t => { q('.zle').textContent = t || ''; q('.zle').hidden = !t; };
      function tryb(nowe, jestHaslo) {
        wejscie.hidden = nowe; ustaw.hidden = !nowe; zmiana.hidden = !jestHaslo; zmiana.textContent = nowe ? 'Mam już hasło' : 'Nie pamiętam hasła';
        zmiana.onclick = () => { pokazBlad(''); tryb(!nowe, true); }; (nowe ? q('.klucz') : wejscie.querySelector('[type=password]')).focus();
      }
      async function licz(f, napis, robota) {
        const g = f.querySelector('button'), stary = g.textContent; pokazBlad(''); g.disabled = true; g.textContent = napis;
        try { await robota(); e.remove(); gotowe(true); } catch (b) { pokazBlad('status' in b ? opisBledu(b) : b.message); }
        g.disabled = false; g.textContent = stary;
      }
      const wpusc = (k, pamietaj) => { zapomnij(); schowek(pamietaj ? 'localStorage' : 'sessionStorage').setItem('wos_klucz', k); };
      wejscie.onsubmit = z => { z.preventDefault(); licz(wejscie, 'Sprawdzam…', async () => {
        const d = await plikHasla(); if (!d) { tryb(true, false); throw new Error('Hasło nie jest jeszcze ustawione.'); }
        const k = await odszyfruj(wejscie.querySelector('[type=password]').value, d);
        try { await zadanie('GET', repo(PRYWATNE), null, k); } catch (b) { if (b.status === 401) tryb(true, true); throw b; }
        wpusc(k, wejscie.querySelector('[type=checkbox]').checked);
      }); };
      ustaw.onsubmit = z => { z.preventDefault(); licz(ustaw, 'Ustawiam…', async () => {
        const k = q('.klucz').value.trim(), h = q('.h1').value, slabe = slabosc(h);
        if (slabe) throw new Error(slabe);
        if (h !== q('.h2').value) throw new Error('Hasła nie są takie same.');
        if (h.includes(k)) throw new Error('Hasło musi być inne niż klucz.');
        await sprawdz(k);
        let stary = null; try { stary = (await zadanie('GET', plikAdres(STRONA, PLIK_HASLA), null, k)).sha; } catch (b) { if (b.status !== 404) throw b; }
        await zadanie('PUT', plikAdres(STRONA, PLIK_HASLA), { message: 'Haslo do panelu', content: doB64(JSON.stringify(await zaszyfruj(h, k))), branch: GALAZ, ...(stary ? { sha: stary } : {}) }, k);
        wpusc(k, true);
      }); };
      if (zDysku) q('.bez').onclick = () => { e.remove(); gotowe(false); };
      tryb(false, true); if (powod) pokazBlad(powod);
      plikHasla().then(d => { if (!d) tryb(true, false); else if (powod) tryb(true, true); }).catch(() => {});
    });
  }
  function usunBaze(n) { return new Promise(ok => { const r = indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = ok; }); }
  async function wyloguj() { zapomnij(); await usunBaze('wellofsouls_panel'); await usunBaze('wellofsouls_strona'); location.reload(); }

  return { STRONA, PRYWATNE, klucz, zapomnij, opisBledu, czytaj, zapisz, wersja, zapiszRazem, doB64, zB64, logowanie, wyloguj };
})();
