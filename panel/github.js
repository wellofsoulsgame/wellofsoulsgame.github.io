'use strict';
// Polaczenie panelu z GitHubem: klucz wlasciciela, odczyt i zapis plikow. Klucz zostaje tylko w tej przegladarce.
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
    if (b.status === 401) return 'Klucz wygasł albo jest zły – zaloguj się ponownie';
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
    catch (b) { throw b.status === 404 ? new Error(`Klucz działa, ale nie widzi miejsca „${PRYWATNE}”. Załóż je (krok 1) i zaznacz je przy tworzeniu klucza (krok 2).`) : new Error(opisBledu(b)); }
    if (!p.private) throw new Error(`Miejsce „${PRYWATNE}” jest publiczne. Zmień je na GitHubie na prywatne (Private), inaczej każdy przeczyta Twoją mapę.`);
    try { await zadanie('GET', repo(STRONA), null, k); } catch (b) { throw new Error(b.status === 404 ? 'Klucz nie widzi strony gry.' : opisBledu(b)); }
    try { await zadanie('GET', plikAdres(PRYWATNE, 'README.md'), null, k); }
    catch (b) {
      if (b.status !== 404) throw new Error(opisBledu(b));
      try { await zadanie('PUT', plikAdres(PRYWATNE, 'README.md'), { message: 'Panel Well of Souls', content: doB64('# Panel Well of Souls\n\nTu panel zapisuje mapę myśli. Nie zmieniać na publiczne.\n') }, k); }
      catch (z) { throw new Error(opisBledu(z)); }   // przy okazji sprawdza prawo zapisu
    }
  }
  function logowanie(powod) {
    return new Promise(gotowe => {
      document.getElementById('logowanie')?.remove();
      const nowe = `https://github.com/new?owner=${KONTO}&name=${PRYWATNE}&visibility=private&description=${encodeURIComponent('Mapa myśli panelu Well of Souls')}`;
      const formularz = `https://github.com/settings/personal-access-tokens/new?name=${encodeURIComponent('Panel Well of Souls')}&target_name=${KONTO}&expires_in=366&contents=write`;
      const e = document.createElement('div'); e.id = 'logowanie';
      e.innerHTML = `<style>
        #logowanie { position: fixed; inset: 0; z-index: 100; overflow: auto; display: flex; padding: 16px; background: #0b0807; color: #e6dccb; font: 16px/1.5 system-ui, "Segoe UI", sans-serif; -webkit-user-select: text; user-select: text; }
        #logowanie form { margin: auto; width: min(460px, 100%); background: #15100d; border: 1px solid rgba(212,171,85,.35); border-radius: 14px; padding: 24px; display: grid; gap: 14px; }
        #logowanie h2 { margin: 0; color: #f0d58f; font-size: 22px; } #logowanie a { color: #f0d58f; } #logowanie p { margin: 0; }
        #logowanie input[type=password] { width: 100%; font: inherit; color: #fff; background: #0b0807; border: 1px solid #6b5a3a; border-radius: 8px; padding: 10px; }
        #logowanie button { font: inherit; font-weight: 700; border: 0; border-radius: 8px; padding: 11px; cursor: pointer; background: #d4ab55; color: #15100d; }
        #logowanie button:disabled { opacity: .6; } #logowanie button.cichy { background: none; color: #a99a85; font-weight: 400; padding: 4px; }
        #logowanie .zle { color: #ff8a7a; } #logowanie li { margin-bottom: 8px; } #logowanie ol { margin: 8px 0 0; padding-left: 22px; } #logowanie summary { cursor: pointer; }
      </style><form><h2>Panel Well of Souls</h2>
        <label>Klucz z GitHuba<input type="password" autocomplete="current-password" required></label>
        <label><input type="checkbox" checked> Pamiętaj mnie na tym urządzeniu</label>
        <p class="zle" role="alert" hidden></p><button>Wejdź</button>
        <details><summary>Nie mam klucza (pierwszy raz)</summary><ol>
          <li><a href="${nowe}" target="_blank" rel="noopener">Załóż prywatne miejsce na mapę</a> – sprawdź, że zaznaczone jest <b>Private</b>, i kliknij <b>Create repository</b>.</li>
          <li><a href="${formularz}" target="_blank" rel="noopener">Utwórz klucz</a> – w <b>Repository access</b> zaznacz <b>Only select repositories</b> i wybierz <b>${PRYWATNE}</b> oraz <b>${STRONA}</b>, potem <b>Generate token</b>.</li>
          <li>Skopiuj klucz i wklej go wyżej. Nikomu go nie wysyłaj. Działa rok.</li></ol></details>
        ${zDysku ? '<button type="button" class="cichy">Na razie bez logowania (zapis tylko na tym komputerze)</button>' : ''}</form>`;
      document.body.append(e);
      const f = e.querySelector('form'), pole = f.querySelector('input[type=password]'), zle = f.querySelector('.zle'), wejdz = f.querySelector('button');
      const pokazBlad = t => { zle.textContent = t; zle.hidden = !t; };
      if (powod) pokazBlad(powod);
      f.onsubmit = async z => {
        z.preventDefault(); const k = pole.value.trim(); pokazBlad(''); wejdz.disabled = true; wejdz.textContent = 'Sprawdzam…';
        try {
          await sprawdz(k); zapomnij();
          schowek(f.querySelector('input[type=checkbox]').checked ? 'localStorage' : 'sessionStorage').setItem('wos_klucz', k);
          e.remove(); gotowe(true);
        } catch (b) { pokazBlad(b.message); wejdz.disabled = false; wejdz.textContent = 'Wejdź'; }
      };
      const bez = f.querySelector('.cichy'); if (bez) bez.onclick = () => { e.remove(); gotowe(false); };
      pole.focus();
    });
  }
  function usunBaze(n) { return new Promise(ok => { const r = indexedDB.deleteDatabase(n); r.onsuccess = r.onerror = r.onblocked = ok; }); }
  async function wyloguj() { zapomnij(); await usunBaze('wellofsouls_panel'); await usunBaze('wellofsouls_strona'); location.reload(); }

  return { STRONA, PRYWATNE, klucz, zapomnij, opisBledu, czytaj, zapisz, wersja, zapiszRazem, doB64, zB64, logowanie, wyloguj };
})();
