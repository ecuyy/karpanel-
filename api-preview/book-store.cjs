'use strict';
const Book = require('./public/book');
function createBookStore(db) {
  const collection = db.collection('previewBooks');
  const scope = tenantId => { if (typeof tenantId !== 'string' || !tenantId) throw new Book.BookError('Oturum gerekli.'); return { _id: tenantId }; };
  return {
    async read(tenantId) { const doc = await collection.findOne(scope(tenantId)); return { revision: doc?.revision || 0, state: doc?.state || Book.empty() }; },
    async command(tenantId, input, now = new Date().toISOString()) {
      for (let attempt = 0; attempt < 5; attempt++) {
        const query = scope(tenantId), doc = await collection.findOne(query), state = doc?.state || Book.empty();
        const next = Book.apply(state, input, now);
        if (next === state) return { revision: doc.revision, state };
        if (Buffer.byteLength(JSON.stringify(next)) > 4 * 1024 * 1024) throw new Book.BookError('Test kayıt alanı sınırına ulaşıldı.');
        const revision = (doc?.revision || 0) + 1;
        if (!doc) {
          try { await collection.insertOne({ ...query, revision, state: next, updatedAt: now }); return { revision, state: next }; }
          catch (e) { if (e.code === 11000) continue; throw e; }
        }
        const saved = await collection.findOneAndUpdate({ ...query, revision: doc.revision }, { $set: { revision, state: next, updatedAt: now } }, { returnDocument: 'after', includeResultMetadata: false });
        if (saved) return { revision, state: next };
      }
      throw new Book.BookError('Kayıt başka bir işlemle güncellendi. Tekrar deneyin.');
    }
  };
}
module.exports = { createBookStore };
