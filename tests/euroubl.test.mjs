import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeEn16931Totals,
  validateAndConvertInvoice,
  GobdArchiveChain,
  centsToAmountString,
} from '../src/euroubl-engine.mjs';

test('Integer-cent VAT calculation prevents BR-CO-15 1-cent rounding drift', () => {
  const totals = computeEn16931Totals([
    { id: '1', name: 'SaaS Pro Seat', qty: 3, unitPrice: '124.99', vatRatePct: 19 },
    { id: '2', name: 'API Add-on', qty: 2, unitPrice: '69.95', vatRatePct: 19 },
  ]);
  // 124.99*3 + 69.95*2 = 514.87; 19% VAT = 97.8253 -> 97.83; Gross = 612.70
  assert.equal(totals.lineExtensionCents, 51487);
  assert.equal(totals.totalTaxCents, 9783);
  assert.equal(totals.taxInclusiveCents, 61270);
  assert.equal(centsToAmountString(totals.taxInclusiveCents), '612.70');
});

test('Validator flags Stripe-style 1-cent BR-CO-15 drift and missing XRechnung BR-DE-15/BR-DE-2 fields, then passes 100/100 after fix', async () => {
  const chain = new GobdArchiveChain();
  const brokenStripeInvoice = {
    profile: 'xrechnung',
    invoiceNo: 'INV-2027-001',
    issueDate: '2027-01-02',
    currency: 'EUR',
    buyerReference: '', // Missing BR-DE-15 Leitweg-ID!
    declaredGrossCents: 61269, // Simulated 1-cent float rounding error!
    seller: { name: 'CloudFlow GmbH', vatId: 'DE123456789', iban: '' }, // Missing IBAN & Contact!
    buyer: { name: 'Muster AG' }, // Missing EAS endpoint!
    lines: [
      { id: '1', name: 'SaaS Pro Seat', qty: 3, unitPrice: '124.99', vatRatePct: 19 },
      { id: '2', name: 'API Add-on', qty: 2, unitPrice: '69.95', vatRatePct: 19 },
    ],
  };

  const before = await validateAndConvertInvoice(brokenStripeInvoice, chain);
  assert.equal(before.compliant, false);
  assert.ok(before.criticalFails >= 2);

  // Remediate missing CIUS fields & use exact integer-cent gross
  const fixedInvoice = {
    ...brokenStripeInvoice,
    buyerReference: '991-12345-67',
    declaredGrossCents: undefined,
    seller: {
      name: 'CloudFlow GmbH',
      vatId: 'DE123456789',
      iban: 'DE89370400440532013000',
      easScheme: 'EM',
      endpointId: 'billing@cloudflow.de',
      contactName: 'Anna Weber',
      contactPhone: '+49 30 5551234',
      contactEmail: 'billing@cloudflow.de',
      street: 'Friedrichstr. 100',
      city: 'Berlin',
      postalCode: '10117',
      country: 'DE',
    },
    buyer: {
      name: 'Muster AG',
      easScheme: '0204',
      endpointId: '991-12345-67',
      street: 'Maximilianstr. 12',
      city: 'Munich',
      postalCode: '80539',
      country: 'DE',
    },
  };

  const after = await validateAndConvertInvoice(fixedInvoice, chain);
  assert.equal(after.score, 100);
  assert.equal(after.compliant, true);
  assert.match(after.xml, /urn:xeinkauf\.de:kosit:xrechnung_3\.0/);
  assert.match(after.xml, /<cbc:PayableAmount currencyID="EUR">612\.70<\/cbc:PayableAmount>/);
  assert.equal(after.chainStatus.valid, true);
  assert.equal(after.chainStatus.checkedCount, 2);
});

test('GoBD SHA-256 archive chain detects XML hash tampering immediately', async () => {
  const chain = new GobdArchiveChain();
  await chain.sealInvoice({ invoiceNo: 'INV-1', profile: 'peppol', xmlContent: '<Invoice>1</Invoice>', score: 100 });
  assert.equal((await chain.verifyChain()).valid, true);

  chain.entries[0].xmlSha256 = '0000tampered';
  const check = await chain.verifyChain();
  assert.equal(check.valid, false);
  assert.equal(check.brokenAtId, 'gobd-0001');
});
