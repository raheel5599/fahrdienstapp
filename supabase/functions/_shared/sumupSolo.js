const API = 'https://api.sumup.com';
const statuses = new Set(['SUCCESSFUL', 'CANCELLED', 'FAILED', 'PENDING', 'REFUNDED']);

export function euroCents(amount) {
  const match = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(String(amount));
  if (!match) throw Error('Eurobetrag mit höchstens zwei Nachkommastellen erforderlich.');
  const cents = Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
  if (!cents) throw Error('Zahlungsbetrag muss größer als null sein.');
  return cents;
}

export function sumupSolo({ apiKey, merchantCode, affiliateKey, appId, fetchImpl = fetch }) {
  if (!apiKey || !/^[A-Z0-9]+$/i.test(merchantCode ?? '') || !affiliateKey || !appId) {
    throw Error('SumUp-Solo-Zugang ist unvollständig konfiguriert.');
  }
  async function request(path, options) {
    const response = await fetchImpl(API + path, {
      ...options, redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    });
    if (!response.ok) return { status: response.status };
    return { status: response.status, data: await response.json() };
  }
  return {
    async start({ readerId, amountCents, returnUrl }) {
      if (!/^rdr_[a-z0-9]+$/i.test(readerId ?? '') || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
        throw Error('Solo-Terminal und Zahlungsbetrag prüfen.');
      }
      const callback = returnUrl ? new URL(returnUrl) : null;
      if (callback && (callback.protocol !== 'https:' || callback.username || callback.password || callback.hash)) {
        throw Error('SumUp-Rückmeldeziel muss eine HTTPS-Adresse sein.');
      }
      const result = await request(`/v0.1/merchants/${merchantCode}/readers/${readerId}/checkout`, {
        method: 'POST',
        body: JSON.stringify({
          total_amount: { currency: 'EUR', minor_unit: 2, value: amountCents },
          affiliate: { app_id: appId, key: affiliateKey },
          ...(callback ? { return_url: callback.href } : {}),
        }),
      });
      const transactionId = result.data?.data?.client_transaction_id;
      if (result.status !== 201 || typeof transactionId !== 'string' || !transactionId.trim()) {
        // A timeout or malformed response must be reconciled before a retry.
        throw Error('SumUp-Start nicht bestätigt. Zahlungsstatus vor erneutem Versuch prüfen.');
      }
      return { transactionId };
    },
    async verify({ transactionId, amountCents }) {
      if (!transactionId || !Number.isSafeInteger(amountCents) || amountCents <= 0) {
        throw Error('Gespeicherte Zahlungsreferenz und Betrag fehlen.');
      }
      const query = new URLSearchParams({ client_transaction_id: transactionId });
      const result = await request(`/v2.1/merchants/${merchantCode}/transactions?${query}`, { method: 'GET' });
      if (result.status === 404) return { status: 'PENDING' };
      const transaction = result.data;
      if (!transaction || transaction.merchant_code !== merchantCode || transaction.client_transaction_id !== transactionId ||
          !statuses.has(transaction.status)) throw Error('SumUp-Transaktion konnte nicht eindeutig abgeglichen werden.');
      if (transaction.status !== 'SUCCESSFUL') return { status: transaction.status };
      if (transaction.currency !== 'EUR' || transaction.payment_type !== 'POS' ||
          euroCents(transaction.amount) !== amountCents || !transaction.id || !Number.isFinite(Date.parse(transaction.timestamp))) {
        throw Error('Betrag, Zahlungsart oder Identität der SumUp-Zahlung weicht ab.');
      }
      return { status: 'SUCCESSFUL', providerId: transaction.id, paidAt: transaction.timestamp };
    },
  };
}
