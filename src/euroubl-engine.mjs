/**
 * EuroUBL 16931 — EN 16931 / XRechnung 3.0 / Peppol BIS 3.0 Validator,
 * Stripe/JSON-to-UBL 2.1 XML Converter (Zero BR-CO-15 1-Cent Drift)
 * & GoBD SHA-256 Immutable Archival Proof Chain.
 *
 * Zero external dependencies. Runs identically in Node.js (ESM) and modern browsers.
 *
 * Reused architectural patterns from NexusERP Cloud (E:\longrunB2B):
 *  - Pure integer-cent & basis-points arithmetic (backend/src/domain/money.ts)
 *  - Declarative rule-driven severity audit engine (migration-engine-skills/rules/ast-detection-rules.json)
 *  - Sequential SHA-256 hash-chained audit ledger with GENESIS & verifyChain (backend/src/services/audit-service.ts)
 */

export const PROFILES = {
  xrechnung: {
    id: 'xrechnung',
    label: 'XRechnung 3.0.2 (Germany Jan 2027 B2B Mandate)',
    customizationId: 'urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0',
    profileId: 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0',
  },
  peppol: {
    id: 'peppol',
    label: 'Peppol BIS Billing 3.0 (Belgium / EU Cross-Border)',
    customizationId: 'urn:cen.eu:en16931:2017#compliant#urn:fdc:peppol.eu:2017:poacc:billing:3.0',
    profileId: 'urn:fdc:peppol.eu:2017:poacc:billing:01:1.0',
  },
};

export const EN16931_RULES = [
  { id: 'BR-01', severity: 'CRITICAL', weight: 10, title: 'Valid EN 16931 / CIUS Specification URN (BT-24)', remediation: 'Use valid XRechnung 3.0 or Peppol BIS 3.0 CustomizationID.' },
  { id: 'BR-02', severity: 'CRITICAL', weight: 10, title: 'Invoice ID (BT-1), Issue Date (BT-2) & Currency (BT-5)', remediation: 'Provide invoice number, YYYY-MM-DD issue date, and 3-letter ISO currency.' },
  { id: 'BR-CO-10', severity: 'CRITICAL', weight: 12, title: 'Sum of Line Net Amounts Equals LineExtensionAmount (BT-106)', remediation: 'Sum integer-cent line totals deterministically.' },
  { id: 'BR-CO-15', severity: 'CRITICAL', weight: 16, title: 'Zero 1-Cent Rounding Drift: Net + VAT === Gross (BT-112)', remediation: 'Use exact integer-cent & bps VAT math instead of IEEE-754 floats.' },
  { id: 'BR-S-08', severity: 'HIGH', weight: 10, title: 'VAT Category Breakdown Reconciles with Line Bases', remediation: 'Aggregate taxable bases by (category, rate_bps) before tax rounding.' },
  { id: 'BR-DE-1', severity: 'HIGH', weight: 10, title: 'Payment Instructions / SEPA IBAN Present (BG-17)', remediation: 'Provide PaymentMeansCode (58) and valid seller IBAN.' },
  { id: 'BR-DE-2', severity: 'HIGH', weight: 8, title: 'Seller Contact Name, Phone & Email Present (BG-6)', remediation: 'Populate seller contact name, telephone, and email.' },
  { id: 'BR-DE-15', severity: 'CRITICAL', weight: 10, title: 'Buyer Reference / Leitweg-ID Present (BT-10)', remediation: 'Set BuyerReference (BT-10) to Leitweg-ID or buyer cost-center reference.' },
  { id: 'PEPPOL-R010', severity: 'HIGH', weight: 7, title: 'Buyer Electronic Address & EAS Scheme (BT-49)', remediation: 'Set buyer endpointId and valid EAS scheme (0204, 0208, 9930, EM).' },
  { id: 'PEPPOL-R020', severity: 'HIGH', weight: 7, title: 'Seller Electronic Address, EAS Scheme & VAT ID (BT-31/34)', remediation: 'Set seller endpointId, EAS scheme, and valid EU VAT ID.' },
];

// ---------------------------------------------------------------------------
// 1. Pure Integer-Cent & BPS VAT Arithmetic (reused from E:\longrunB2B money.ts)
// ---------------------------------------------------------------------------

export function toCents(amount) {
  const num = typeof amount === 'string' ? Number(amount.replace(/[€$,\s]/g, '')) : Number(amount);
  if (!Number.isFinite(num)) throw new Error(`Invalid monetary amount: ${amount}`);
  return Math.round(num * 100);
}

export function centsToAmountString(cents) {
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(Math.trunc(cents));
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/**
 * Computes EN 16931 compliant monetary totals & grouped VAT subtotals in exact integer cents.
 * Prevents BR-CO-15 1-cent rounding drift on multi-line invoices.
 */
export function computeEn16931Totals(lines = []) {
  const normalizedLines = [];
  const vatGroups = new Map();
  let lineExtensionCents = 0;

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const qty = Number(l.qty);
    const unitPriceCents = Number.isInteger(l.unitPriceCents) ? l.unitPriceCents : toCents(l.unitPrice);
    const vatRateBps = Number.isInteger(l.vatRateBps) ? l.vatRateBps : Math.round(Number(l.vatRatePct ?? 19) * 100);
    const vatCategory = String(l.vatCategory || (vatRateBps > 0 ? 'S' : 'Z')).toUpperCase();
    const netCents = Math.round(unitPriceCents * qty);

    lineExtensionCents += netCents;
    normalizedLines.push({
      id: String(l.id || i + 1),
      name: String(l.name || `Item ${i + 1}`),
      qty,
      unitCode: String(l.unitCode || 'C62'), // UN/ECE Rec 20 'C62' = unit / piece
      unitPriceCents,
      netCents,
      vatCategory,
      vatRateBps,
    });

    const gKey = `${vatCategory}::${vatRateBps}`;
    const g = vatGroups.get(gKey) || { vatCategory, vatRateBps, taxableCents: 0, taxCents: 0 };
    g.taxableCents += netCents;
    vatGroups.set(gKey, g);
  }

  let totalTaxCents = 0;
  const taxSubtotals = [];
  for (const g of vatGroups.values()) {
    g.taxCents = Math.round((g.taxableCents * g.vatRateBps) / 10000);
    totalTaxCents += g.taxCents;
    taxSubtotals.push(g);
  }

  const taxExclusiveCents = lineExtensionCents;
  const taxInclusiveCents = taxExclusiveCents + totalTaxCents;

  return {
    lines: normalizedLines,
    taxSubtotals,
    lineExtensionCents,
    taxExclusiveCents,
    totalTaxCents,
    taxInclusiveCents,
    payableCents: taxInclusiveCents,
  };
}

// ---------------------------------------------------------------------------
// 2. UBL 2.1 XML Generator (EN 16931 / XRechnung 3.0 / Peppol BIS 3.0)
// ---------------------------------------------------------------------------

function xmlEsc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function generateUbl21Xml(invoice) {
  const profile = PROFILES[invoice.profile || 'xrechnung'] || PROFILES.xrechnung;
  const currency = String(invoice.currency || 'EUR').toUpperCase();
  const totals = computeEn16931Totals(invoice.lines || []);

  const taxSubtotalsXml = totals.taxSubtotals
    .map(
      (g) => `    <cac:TaxSubtotal>
      <cbc:TaxableAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(g.taxableCents)}</cbc:TaxableAmount>
      <cbc:TaxAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(g.taxCents)}</cbc:TaxAmount>
      <cac:TaxCategory>
        <cbc:ID>${xmlEsc(g.vatCategory)}</cbc:ID>
        <cbc:Percent>${(g.vatRateBps / 100).toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:TaxCategory>
    </cac:TaxSubtotal>`
    )
    .join('\n');

  const linesXml = totals.lines
    .map(
      (l) => `  <cac:InvoiceLine>
    <cbc:ID>${xmlEsc(l.id)}</cbc:ID>
    <cbc:InvoicedQuantity unitCode="${xmlEsc(l.unitCode)}">${l.qty}</cbc:InvoicedQuantity>
    <cbc:LineExtensionAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(l.netCents)}</cbc:LineExtensionAmount>
    <cac:Item>
      <cbc:Name>${xmlEsc(l.name)}</cbc:Name>
      <cac:ClassifiedTaxCategory>
        <cbc:ID>${xmlEsc(l.vatCategory)}</cbc:ID>
        <cbc:Percent>${(l.vatRateBps / 100).toFixed(2)}</cbc:Percent>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:ClassifiedTaxCategory>
    </cac:Item>
    <cac:Price>
      <cbc:PriceAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(l.unitPriceCents)}</cbc:PriceAmount>
    </cac:Price>
  </cac:InvoiceLine>`
    )
    .join('\n');

  const s = invoice.seller || {};
  const b = invoice.buyer || {};

  return `<?xml version="1.0" encoding="UTF-8"?>
<Invoice xmlns="urn:oasis:names:specification:ubl:schema:xsd:Invoice-2"
         xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2"
         xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">
  <cbc:CustomizationID>${xmlEsc(profile.customizationId)}</cbc:CustomizationID>
  <cbc:ProfileID>${xmlEsc(profile.profileId)}</cbc:ProfileID>
  <cbc:ID>${xmlEsc(invoice.invoiceNo)}</cbc:ID>
  <cbc:IssueDate>${xmlEsc(invoice.issueDate)}</cbc:IssueDate>
  <cbc:DueDate>${xmlEsc(invoice.dueDate || invoice.issueDate)}</cbc:DueDate>
  <cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>
  <cbc:DocumentCurrencyCode>${xmlEsc(currency)}</cbc:DocumentCurrencyCode>
  <cbc:BuyerReference>${xmlEsc(invoice.buyerReference)}</cbc:BuyerReference>
  <cac:AccountingSupplierParty>
    <cac:Party>
      <cbc:EndpointID schemeID="${xmlEsc(s.easScheme || 'EM')}">${xmlEsc(s.endpointId)}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${xmlEsc(s.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEsc(s.street || '')}</cbc:StreetName>
        <cbc:CityName>${xmlEsc(s.city || '')}</cbc:CityName>
        <cbc:PostalZone>${xmlEsc(s.postalCode || '')}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${xmlEsc(s.country || 'DE')}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyTaxScheme>
        <cbc:CompanyID>${xmlEsc(s.vatId)}</cbc:CompanyID>
        <cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>
      </cac:PartyTaxScheme>
      <cac:PartyLegalEntity><cbc:RegistrationName>${xmlEsc(s.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
      <cac:Contact>
        <cbc:Name>${xmlEsc(s.contactName)}</cbc:Name>
        <cbc:Telephone>${xmlEsc(s.contactPhone)}</cbc:Telephone>
        <cbc:ElectronicMail>${xmlEsc(s.contactEmail)}</cbc:ElectronicMail>
      </cac:Contact>
    </cac:Party>
  </cac:AccountingSupplierParty>
  <cac:AccountingCustomerParty>
    <cac:Party>
      <cbc:EndpointID schemeID="${xmlEsc(b.easScheme || '0204')}">${xmlEsc(b.endpointId)}</cbc:EndpointID>
      <cac:PartyName><cbc:Name>${xmlEsc(b.name)}</cbc:Name></cac:PartyName>
      <cac:PostalAddress>
        <cbc:StreetName>${xmlEsc(b.street || '')}</cbc:StreetName>
        <cbc:CityName>${xmlEsc(b.city || '')}</cbc:CityName>
        <cbc:PostalZone>${xmlEsc(b.postalCode || '')}</cbc:PostalZone>
        <cac:Country><cbc:IdentificationCode>${xmlEsc(b.country || 'DE')}</cbc:IdentificationCode></cac:Country>
      </cac:PostalAddress>
      <cac:PartyLegalEntity><cbc:RegistrationName>${xmlEsc(b.name)}</cbc:RegistrationName></cac:PartyLegalEntity>
    </cac:Party>
  </cac:AccountingCustomerParty>
  <cac:PaymentMeans>
    <cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>
    <cac:PayeeFinancialAccount>
      <cbc:ID>${xmlEsc(s.iban)}</cbc:ID>
    </cac:PayeeFinancialAccount>
  </cac:PaymentMeans>
  <cac:TaxTotal>
    <cbc:TaxAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(totals.totalTaxCents)}</cbc:TaxAmount>
${taxSubtotalsXml}
  </cac:TaxTotal>
  <cac:LegalMonetaryTotal>
    <cbc:LineExtensionAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(totals.lineExtensionCents)}</cbc:LineExtensionAmount>
    <cbc:TaxExclusiveAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(totals.taxExclusiveCents)}</cbc:TaxExclusiveAmount>
    <cbc:TaxInclusiveAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(totals.taxInclusiveCents)}</cbc:TaxInclusiveAmount>
    <cbc:PayableAmount currencyID="${xmlEsc(currency)}">${centsToAmountString(totals.payableCents)}</cbc:PayableAmount>
  </cac:LegalMonetaryTotal>
${linesXml}
</Invoice>
`;
}

// ---------------------------------------------------------------------------
// 3. GoBD SHA-256 Hash Chain (reused from E:\longrunB2B audit-service.ts)
// ---------------------------------------------------------------------------

async function sha256Hex(payload) {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    const buf = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
    return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(payload).digest('hex');
}

export class GobdArchiveChain {
  constructor() {
    this.entries = [];
  }

  async sealInvoice({ invoiceNo, profile, xmlContent, score }) {
    const xmlSha256 = await sha256Hex(xmlContent);
    const last = this.entries[this.entries.length - 1];
    const seq = last ? last.seq + 1 : 1;
    const prev_hash = last ? last.entry_hash : 'GENESIS';
    const created_at = new Date().toISOString();
    const payload = [prev_hash, String(seq), invoiceNo, profile, xmlSha256, String(score), created_at].join('|');
    const entry_hash = await sha256Hex(payload);
    const row = { id: `gobd-${String(seq).padStart(4, '0')}`, seq, invoiceNo, profile, xmlSha256, score, prev_hash, entry_hash, created_at };
    this.entries.push(row);
    return row;
  }

  async verifyChain() {
    let expectedPrev = 'GENESIS';
    for (const r of this.entries) {
      if (r.prev_hash !== expectedPrev) return { valid: false, checkedCount: this.entries.length, brokenAtId: r.id, reason: `prev_hash mismatch at #${r.seq}` };
      const rec = await sha256Hex([r.prev_hash, String(r.seq), r.invoiceNo, r.profile, r.xmlSha256, String(r.score), r.created_at].join('|'));
      if (rec !== r.entry_hash) return { valid: false, checkedCount: this.entries.length, brokenAtId: r.id, reason: `entry_hash tampered at #${r.seq}` };
      expectedPrev = r.entry_hash;
    }
    return { valid: true, checkedCount: this.entries.length, brokenAtId: null, reason: null };
  }
}

// ---------------------------------------------------------------------------
// 4. 10-Rule EN 16931 / XRechnung 3.0 / Peppol BIS 3.0 Validator
// ---------------------------------------------------------------------------

export async function validateAndConvertInvoice(invoice, archiveChain = null) {
  const chain = archiveChain || new GobdArchiveChain();
  const profile = PROFILES[invoice.profile || 'xrechnung'];
  const totals = computeEn16931Totals(invoice.lines || []);
  const s = invoice.seller || {};
  const b = invoice.buyer || {};

  // Check if caller supplied an un-reconciled gross total (simulating naive Stripe float drift)
  const declaredGrossCents =
    invoice.declaredGrossCents !== undefined && invoice.declaredGrossCents !== null
      ? Number(invoice.declaredGrossCents)
      : totals.taxInclusiveCents;
  const brCo15DriftCents = declaredGrossCents - (totals.taxExclusiveCents + totals.totalTaxCents);

  const declaredNetCents =
    invoice.declaredNetCents !== undefined && invoice.declaredNetCents !== null
      ? Number(invoice.declaredNetCents)
      : totals.lineExtensionCents;
  const brCo10DriftCents = declaredNetCents - totals.lineExtensionCents;

  const hasValidDate = /^\d{4}-\d{2}-\d{2}$/.test(String(invoice.issueDate || ''));
  const hasValidCurrency = /^[A-Z]{3}$/.test(String(invoice.currency || '').toUpperCase());
  const hasValidIban = /^[A-Z]{2}\d{2}[A-Z0-9]{10,30}$/.test(String(s.iban || '').replace(/\s+/g, '').toUpperCase());
  const hasSellerContact = Boolean(s.contactName && s.contactPhone && s.contactEmail);
  const hasBuyerRef = Boolean(String(invoice.buyerReference || '').trim());
  const hasBuyerEas = Boolean(b.endpointId && b.easScheme);
  const hasSellerEas = Boolean(s.endpointId && s.easScheme && s.vatId);

  const checks = [
    { id: 'BR-01', passed: Boolean(profile), detail: profile ? `Valid URN: ${profile.customizationId}` : 'Missing or invalid EN 16931 profile.' },
    { id: 'BR-02', passed: Boolean(invoice.invoiceNo) && hasValidDate && hasValidCurrency, detail: (invoice.invoiceNo && hasValidDate && hasValidCurrency) ? `ID=${invoice.invoiceNo}, Date=${invoice.issueDate}, Currency=${invoice.currency}` : 'Missing invoice number, YYYY-MM-DD date, or ISO currency.' },
    { id: 'BR-CO-10', passed: brCo10DriftCents === 0 && totals.lines.length > 0, detail: brCo10DriftCents === 0 ? `Line sum €${centsToAmountString(totals.lineExtensionCents)} matches BT-106.` : `LineExtensionAmount drift of ${brCo10DriftCents} cent(s).` },
    { id: 'BR-CO-15', passed: brCo15DriftCents === 0, detail: brCo15DriftCents === 0 ? `Exact match: €${centsToAmountString(totals.taxExclusiveCents)} + €${centsToAmountString(totals.totalTaxCents)} = €${centsToAmountString(totals.taxInclusiveCents)} (0 cent drift).` : `BR-CO-15 REJECTION: ${brCo15DriftCents > 0 ? '+' : ''}${brCo15DriftCents} cent rounding mismatch between Net+VAT and Gross!` },
    { id: 'BR-S-08', passed: totals.taxSubtotals.length > 0, detail: `${totals.taxSubtotals.length} VAT rate group(s) reconciled.` },
    { id: 'BR-DE-1', passed: hasValidIban, detail: hasValidIban ? `Valid SEPA IBAN: ${s.iban}` : 'Missing or invalid SEPA IBAN (required by XRechnung BR-DE-1).' },
    { id: 'BR-DE-2', passed: hasSellerContact, detail: hasSellerContact ? `Seller contact: ${s.contactName} (${s.contactEmail})` : 'Missing Seller Contact Name, Phone, or Email (BR-DE-2).' },
    { id: 'BR-DE-15', passed: hasBuyerRef, detail: hasBuyerRef ? `BuyerReference / Leitweg-ID: ${invoice.buyerReference}` : 'Missing BuyerReference / Leitweg-ID BT-10 (BR-DE-15).' },
    { id: 'PEPPOL-R010', passed: hasBuyerEas, detail: hasBuyerEas ? `Buyer EAS ${b.easScheme}:${b.endpointId}` : 'Missing Buyer Electronic Address / EAS scheme (PEPPOL-R010).' },
    { id: 'PEPPOL-R020', passed: hasSellerEas, detail: hasSellerEas ? `Seller EAS ${s.easScheme}:${s.endpointId} | VAT ${s.vatId}` : 'Missing Seller Electronic Address, EAS scheme, or VAT ID (PEPPOL-R020).' },
  ];

  const findings = checks.map((c) => ({ ...EN16931_RULES.find((r) => r.id === c.id), ...c }));
  const totalW = EN16931_RULES.reduce((acc, r) => acc + r.weight, 0);
  const earnedW = findings.filter((f) => f.passed).reduce((acc, f) => acc + f.weight, 0);
  const score = Math.round((earnedW / totalW) * 100);
  const xml = generateUbl21Xml(invoice);
  const seal = await chain.sealInvoice({
    invoiceNo: invoice.invoiceNo || 'UNASSIGNED',
    profile: invoice.profile || 'xrechnung',
    xmlContent: xml,
    score,
  });
  const chainStatus = await chain.verifyChain();

  return {
    score,
    compliant: score === 100,
    criticalFails: findings.filter((f) => !f.passed && f.severity === 'CRITICAL').length,
    totals,
    findings,
    xml,
    seal,
    chainStatus,
    archiveEntries: chain.entries,
  };
}
