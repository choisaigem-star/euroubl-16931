# EuroUBL 16931 — XRechnung 3.0 & Peppol BIS 3.0 Validator, Stripe-to-UBL 2.1 XML Converter & GoBD SHA-256 Archiver

**Zero-dependency, 100% client-side EN 16931 e-invoicing pre-flight validator and UBL 2.1 XML generator built for Germany's January 1, 2027 B2B e-invoicing mandate and Belgium/EU Peppol BIS 3.0 compliance.**

## Why EuroUBL 16931?
1. **Eliminates `BR-CO-15` 1-Cent Float Rounding Rejections**: Computes line nets, grouped VAT subtotals (`19%`, `21%`, `20%`, `7%`, `0%`), and gross totals strictly in integer cents + basis points (`bps`).
2. **10-Rule EN 16931 / XRechnung 3.0 / Peppol BIS 3.0 Pre-Flight Check**: Catches missing German `Leitweg-ID` (`BR-DE-15`), missing Seller Contact (`BR-DE-2`), missing SEPA IBAN (`BR-DE-1`), `BR-CO-15` rounding drift, and missing Peppol EAS electronic addresses (`0204`, `0208`, `9930`, `EM`).
3. **1-Click Stripe JSON → UBL 2.1 `.xml` Export**: Outputs standards-compliant `<Invoice>` UBL 2.1 XML with exact `CustomizationID` URNs ready for KosIT / Peppol Access Point validation.
4. **GoBD SHA-256 Immutable Archive Chain**: Seals each generated XML payload's SHA-256 digest into a sequential `GENESIS -> entry_hash` chain for 10-year tax audit verifiability.

## Quick Start
- **Run Automated Tests (Node 18+)**:
  ```bash
  npm test
  ```
- **Self-Host with Docker**:
  ```bash
  docker build -t euroubl-16931 .
  docker run -p 8080:80 euroubl-16931
  ```

## License
MIT
