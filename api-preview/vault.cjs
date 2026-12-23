'use strict';
const crypto = require('node:crypto');
function createVault(encoded) {
  if (typeof encoded !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) throw Error('Test anahtarı yapılandırılmamış');
  const key = Buffer.from(encoded, 'base64');
  if (key.length !== 32 || key.toString('base64') !== encoded) throw Error('Test anahtarı geçersiz');
  const aad = context => Buffer.from(JSON.stringify(['kh-api-preview-v1', context.tenantId, context.sellerId]));
  return {
    seal(value, context) {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
      cipher.setAAD(aad(context));
      const data = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
      return { version: 1, iv: iv.toString('base64'), data: data.toString('base64'), tag: cipher.getAuthTag().toString('base64') };
    },
    open(record, context) {
      if (record?.version !== 1) throw Error('Bağlantı anahtarı okunamadı');
      const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(record.iv, 'base64'));
      decipher.setAAD(aad(context));
      decipher.setAuthTag(Buffer.from(record.tag, 'base64'));
      return JSON.parse(Buffer.concat([decipher.update(Buffer.from(record.data, 'base64')), decipher.final()]).toString('utf8'));
    }
  };
}
module.exports = { createVault };
