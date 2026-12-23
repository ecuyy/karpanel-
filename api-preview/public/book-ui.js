(function (root) {
  'use strict';
  root.KHAccounting = { create(options) {
    const { el: $, node, money, api, mode, changed, message } = options, Book = root.KHBook;
    let state = Book.demo(), revision = 0, section = 'summary';
    let filter = {}, requestIds = {};
    const names = { income: 'Gelir', expense: 'Gider', transfer: 'Transfer / kart ödemesi', receivable: 'Cari alacak', payable: 'Cari borç', collection: 'Tahsilat', payment: 'Cari ödeme' };
    const kindNames = { bank: 'Banka hesabı', cash: 'Nakit kasa', card: 'Kredi kartı' };
    const today = () => root.KHProfit.day(Date.now());
    const requestId = () => crypto.randomUUID();
    const cents = id => { const raw = $(id).value; if (raw === '' || !Number.isFinite(Number(raw))) throw Error('Geçerli bir tutar girin.'); return root.KHProfit.cents(Number(raw)); };
    const noteCell = (title, note) => { const n = node('td'); n.append(node('span', title, 'order-id')); if (note) n.append(node('span', note, 'cell-sub')); return n; };
    function table(targetId, headers, rows) {
      const target = $(targetId); target.replaceChildren();
      if (!rows.length) { target.append(node('div', 'Bu bölümde henüz kayıt yok.', 'empty')); return; }
      const table = node('table'), head = node('thead'), headRow = node('tr'), body = node('tbody');
      for (const h of headers) headRow.append(node('th', h));
      head.append(headRow); for (const row of rows) { const tr = node('tr'); tr.append(...row); body.append(tr); }
      table.append(head, body); target.append(table);
    }
    function button(text, handler, cls = 'edit-cost') { const b = node('button', text, cls); b.type = 'button'; b.addEventListener('click', handler); return b; }
    function select(id, items, placeholder = '') {
      const box = $(id), value = box.value; box.replaceChildren();
      if (placeholder) { const option = node('option', placeholder); option.value = ''; box.append(option); }
      for (const item of items) { const option = node('option', item.name); option.value = item.id; box.append(option); }
      if (items.some(item => item.id === value)) box.value = value;
    }
    function showSection(name) {
      section = name;
      document.querySelectorAll('.book-panel').forEach(p => { p.hidden = p.id !== 'book-' + name; });
      document.querySelectorAll('[data-book-tab]').forEach(b => b.classList.toggle('selected', b.dataset.bookTab === name));
    }
    async function command(c) {
      if (mode() === 'connected') { const result = await api('/api/accounting', c); state = result.state; revision = result.revision; }
      else { state = Book.apply(state, c); revision++; }
      changed();
    }
    async function runButton(event, commandValue, success) {
      const b = event.currentTarget; b.disabled = true;
      try { await command({ requestId: requestId(), ...commandValue }); message(success + (mode() === 'demo' ? ' Örnek kayıttır; sayfa yenilenince sıfırlanır.' : '')); }
      catch (e) { message(e.message, true); } finally { b.disabled = false; }
    }
    function accountName(id) { return state.accounts.find(a => a.id === id)?.name || '—'; }
    function partyName(id) { return state.parties.find(p => p.id === id)?.name || ''; }
    function entryRows(entries, short = false) {
      return entries.map(e => {
        const action = node('td'), mark = node('td'), type = names[e.type];
        mark.append(node('span', e.voided ? 'İptal edildi' : type, 'status ' + (e.voided ? 'excluded' : ['expense', 'payable', 'payment'].includes(e.type) ? 'pending' : 'matched')));
        if (!short) action.append(button(e.voided ? 'Geri al' : 'İptal et', event => runButton(event, { kind: e.voided ? 'restore' : 'void', entryId: e.id }, e.voided ? 'Kayıt geri alındı.' : 'Kayıt iptal edildi.')));
        const account = e.type === 'transfer' ? accountName(e.accountId) + ' → ' + accountName(e.targetAccountId) : e.accountId ? accountName(e.accountId) : 'Cari kayıt';
        const amount = node('td', money(e.amountCents), 'number ' + (e.voided ? 'book-voided' : ['expense', 'payable', 'payment'].includes(e.type) ? 'bad' : e.type === 'transfer' ? '' : 'good'));
        return [node('td', e.date), mark, noteCell(e.category, e.note), noteCell(account, partyName(e.partyId)), amount, ...(short ? [] : [action])];
      });
    }
    function render(nextFilter = filter) {
      filter = nextFilter;
      const r = Book.report(state, filter);
      for (const [id, value] of Object.entries({ 'book-overview-income': r.income, 'book-overview-expense': r.expense, 'book-overview-difference': r.recordedDifference, 'book-overview-liquid': r.liquid, 'book-liquid': r.liquid, 'book-card-debt': r.cardDebt, 'book-receivable': r.receivable, 'book-payable': r.payable, 'book-income': r.income, 'book-expense': r.expense, 'book-difference': r.recordedDifference })) $(id).textContent = money(value);
      for (const id of ['book-overview-difference', 'book-difference']) { $(id).classList.toggle('bad', r.recordedDifference < 0); $(id).classList.toggle('good', r.recordedDifference >= 0); }
      select('book-account-filter', state.accounts, 'Tüm hesaplar');
      const accountFilter = $('book-account-filter').value;
      const entries = r.entries.filter(e => !accountFilter || e.accountId === accountFilter || e.targetAccountId === accountFilter);
      table('book-recent', ['TARİH', 'İŞLEM', 'KATEGORİ / AÇIKLAMA', 'HESAP / CARİ', 'TUTAR'], entryRows(r.entries.slice(0, 5), true));
      table('book-entry-table', ['TARİH', 'İŞLEM', 'KATEGORİ / AÇIKLAMA', 'HESAP / CARİ', 'TUTAR', ''], entryRows(entries));
      $('book-account-cards').replaceChildren();
      if (!r.accounts.length) $('book-account-cards').append(node('div', 'İlk banka veya kasa hesabını ekleyerek başla.', 'empty'));
      for (const a of r.accounts) {
        const card = node('article', null, 'card book-account-card'), heading = node('div', null, 'card-heading'), headingText = node('div');
        headingText.append(node('h2', a.name), node('p', kindNames[a.accountKind])); heading.append(headingText, node('span', 'TRY', 'small-badge')); card.append(heading);
        const body = node('div', null, 'book-account-body'); body.append(node('small', a.accountKind === 'card' ? 'Güncel borç' : 'Güncel bakiye'), node('strong', money(a.accountKind === 'card' ? a.debt : a.balance), a.accountKind === 'card' ? 'bad' : ''));
        if (a.accountKind === 'card') {
          const list = node('dl', null, 'book-card-details');
          for (const [label, value] of [['Toplam limit', money(a.creditLimit)], ['Kullanılabilir limit', money(a.available)], ['Hesap kesim günü', 'Her ay ' + a.cutoffDay], ['Son ödeme günü', 'Her ay ' + a.dueDay]]) { const row = node('div'); row.append(node('dt', label), node('dd', value)); list.append(row); }
          body.append(list);
        }
        if (a.iban) body.append(node('p', a.iban, 'book-iban'));
        if (a.note) body.append(node('p', a.note, 'book-account-note'));
        const tools = node('div', null, 'book-account-tools');
        tools.append(button('Hareketleri gör', () => { $('book-account-filter').value = a.id; showSection('entries'); render(); }, 'text-button'));
        if (a.accountKind === 'card') tools.append(button('Kart borcu ödemesi', () => openEntry('transfer', null, a.id), 'text-button'));
        body.append(tools); card.append(body); $('book-account-cards').append(card);
      }
      table('book-party-table', ['CARİ', 'TÜR', 'ALACAĞIMIZ', 'BORCUMUZ', 'İŞLEM'], r.parties.map(p => {
        const action = node('td', null, 'book-row-actions');
        if (p.receivable > 0) action.append(button('Tahsilat kaydet', () => openEntry('collection', p.id)));
        if (p.payable > 0) action.append(button('Ödeme kaydet', () => openEntry('payment', p.id)));
        action.append(button('Borç / alacak ekle', () => openEntry(p.partyKind === 'customer' ? 'receivable' : 'payable', p.id)));
        return [noteCell(p.name, p.note), node('td', { supplier: 'Tedarikçi', customer: 'Müşteri', both: 'Müşteri + tedarikçi' }[p.partyKind]), node('td', money(p.receivable), 'number good'), node('td', money(p.payable), 'number bad'), action];
      }));
      table('book-plan-table', ['TARİH', 'PLAN', 'HESAP', 'TUTAR', 'DURUM', 'İŞLEM'], r.plans.map(p => {
        const badge = node('td'), action = node('td', null, 'book-row-actions');
        const label = p.status === 'posted' ? 'Kayda geçti' : p.status === 'reversed' ? 'İşlem iptal' : p.dueDate <= today() ? 'Vadesi geldi' : 'Planlandı';
        badge.append(node('span', label, 'status ' + (p.status === 'posted' ? 'matched' : 'pending')));
        if (p.status === 'planned') {
          action.append(button(p.type === 'expense' ? 'Ödendi olarak kaydet' : 'Tahsil edildi olarak kaydet', event => runButton(event, { kind: 'post-plan', planId: p.id }, 'Gerçekleşen işlem kaydedildi.')));
          action.append(button('Planı iptal et', event => runButton(event, { kind: 'void-plan', planId: p.id }, 'Plan iptal edildi.')));
        }
        return [node('td', p.dueDate), noteCell(p.note, p.type === 'expense' ? 'Yapılacak ödeme' : 'Beklenen tahsilat'), node('td', accountName(p.accountId)), node('td', money(p.amountCents), 'number'), badge, action];
      }));
    }
    function open(id) { requestIds[id] = requestId(); const form = $(id).querySelector('form'); form.reset(); const error = form.querySelector('.error-text'); if (error) error.textContent = ''; $(id).showModal(); }
    function updateEntry() {
      const type = $('book-entry-type').value, needsAccount = !['receivable', 'payable'].includes(type), needsParty = ['receivable', 'payable', 'payment', 'collection'].includes(type);
      $('book-entry-account-label').hidden = !needsAccount; $('book-entry-account').required = needsAccount;
      $('book-entry-target-label').hidden = type !== 'transfer'; $('book-entry-target').required = type === 'transfer';
      $('book-entry-party-label').hidden = !needsParty; $('book-entry-party').required = needsParty;
      select('book-entry-account', state.accounts.filter(a => !['income', 'collection', 'transfer'].includes(type) || a.accountKind !== 'card'), 'Hesap seç');
      select('book-entry-target', state.accounts, 'Hedef seç'); select('book-entry-party', state.parties, 'Cari seç');
      $('book-entry-category').value = names[type];
    }
    function openEntry(type = 'income', partyId, targetId) {
      open('book-entry-dialog'); $('book-entry-type').value = type; $('book-entry-date').value = today(); updateEntry();
      if (partyId) $('book-entry-party').value = partyId;
      if (targetId) $('book-entry-target').value = targetId;
    }
    function updateAccount() {
      const card = $('book-account-kind').value === 'card'; $('book-card-fields').hidden = !card;
      $('book-opening-label').textContent = card ? 'Mevcut kart borcu (TL)' : 'Açılış bakiyesi (TL)';
      $('book-account-opening').min = card ? '0' : '-10000000';
      for (const id of ['book-account-limit', 'book-account-cutoff', 'book-account-due']) $(id).required = card;
    }
    function bind(formId, dialogId, build) {
      $(formId).addEventListener('submit', async event => {
        event.preventDefault(); const b = event.submitter, error = $(formId).querySelector('.error-text'); b.disabled = true; error.textContent = '';
        try { await command({ requestId: requestIds[dialogId], ...build() }); $(dialogId).close(); message('Kayıt eklendi.' + (mode() === 'demo' ? ' Test kaydı sayfa yenilenince sıfırlanır.' : '')); }
        catch (e) { error.textContent = e.message; } finally { b.disabled = false; }
      });
    }
    document.querySelectorAll('[data-book-tab]').forEach(b => b.addEventListener('click', () => showSection(b.dataset.bookTab)));
    document.querySelectorAll('[data-book-close]').forEach(b => b.addEventListener('click', () => $(b.dataset.bookClose).close()));
    $('book-add-entry').addEventListener('click', () => openEntry()); $('book-entry-type').addEventListener('change', updateEntry);
    $('book-account-filter').addEventListener('change', () => render());
    $('book-add-account').addEventListener('click', () => { open('book-account-dialog'); $('book-account-date').value = today(); updateAccount(); });
    $('book-account-kind').addEventListener('change', updateAccount);
    $('book-add-party').addEventListener('click', () => { open('book-party-dialog'); $('book-party-date').value = today(); });
    $('book-add-plan').addEventListener('click', () => { open('book-plan-dialog'); $('book-plan-date').value = today(); select('book-plan-account', state.accounts, 'Hesap seç'); });
    $('book-plan-type').addEventListener('change', () => select('book-plan-account', state.accounts.filter(a => $('book-plan-type').value === 'expense' || a.accountKind !== 'card'), 'Hesap seç'));
    bind('book-entry-form', 'book-entry-dialog', () => ({ kind: 'entry', type: $('book-entry-type').value, amountCents: cents('book-entry-amount'), date: $('book-entry-date').value, accountId: $('book-entry-account').value, targetAccountId: $('book-entry-target').value, partyId: $('book-entry-party').value, category: $('book-entry-category').value, note: $('book-entry-note').value }));
    bind('book-account-form', 'book-account-dialog', () => {
      const card = $('book-account-kind').value === 'card', opening = Number($('book-account-opening').value);
      if ($('book-account-opening').value === '' || !Number.isFinite(opening)) throw Error('Açılış bakiyesi girin.');
      return { kind: 'account', accountKind: $('book-account-kind').value, name: $('book-account-name').value, openingCents: root.KHProfit.cents(Math.abs(opening)) * (card || opening < 0 ? -1 : 1), openedOn: $('book-account-date').value, iban: $('book-account-iban').value.toUpperCase(), note: $('book-account-note').value, ...(card ? { creditLimit: cents('book-account-limit'), cutoffDay: Number($('book-account-cutoff').value), dueDay: Number($('book-account-due').value) } : {}) };
    });
    bind('book-party-form', 'book-party-dialog', () => ({ kind: 'party', name: $('book-party-name').value, partyKind: $('book-party-kind').value, openedOn: $('book-party-date').value, openingReceivable: cents('book-party-receivable'), openingPayable: cents('book-party-payable'), note: $('book-party-note').value }));
    bind('book-plan-form', 'book-plan-dialog', () => ({ kind: 'plan', type: $('book-plan-type').value, accountId: $('book-plan-account').value, amountCents: cents('book-plan-amount'), dueDate: $('book-plan-date').value, note: $('book-plan-note').value }));
    return { render, clear() { state = Book.empty(); revision = 0; }, async load() { const result = await api('/api/accounting'); state = result.state; revision = result.revision; }, showSection };
  } };
})(window);
