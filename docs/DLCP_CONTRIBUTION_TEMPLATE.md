# Original bilingual corpus contribution

Prepare 50–100 original English–Dhivehi draft pairs in batches of 25.
Start with everyday language and short material about safety, employment,
procurement and governance. Keep different topics in distinct document
families. Reserve complete unseen families for independent evaluation
before drafting or translating. Keep participant contact details and
signed permissions in the approved private records system.

## Contributor record

| Field | What to supply |
| --- | --- |
| Contributor and permission | Contributor or organization identifier, written permission reference, permitted retention and commercial training/evaluation uses, attribution and any redistribution or processing limits |
| Document identity | Stable document and family identifiers, edition, publisher or contributor, origin and source/target licenses |
| Pair | English original, Dhivehi original, stable anchor such as section or segment ID, legal/general domain and optional meaning, variants and named entities |
| Text origin | Human-origin, AI-assisted draft or synthetic fixture. Record AI assistance in provenance. |
| Review assignment | Independent bilingual reviewer, rights approver and evaluator for reserved reference families |

Register an original source in Corpus Studio before adding pairs.
For CSV or JSONL import, use exactly `en`, `dv`, `anchor`, and `domain`.
Use `legal` for legal or policy-style text and `general` for other text.
Select the source edition and text origin and enter the consent evidence
separately in the import screen. Preview each batch before importing drafts.
The linked CSV contains synthetic examples. [CSV template](../fixtures/synthetic/corpus-contribution-template.csv)

## Review workflow

1. Enter or import original wording, then compare the normalized preview.
   Keep a separate contribution record for each source and edition.
2. Put independent references in the evaluator-only lane. Keep unseen
   document families separate from training and validation. A second
   qualified reviewer should resolve held-out legal disagreements.
3. Before submission, check both scripts, numbers, named entities,
   source anchor and text origin. Set alignment after comparing both
   sides and add a short reason for submission.
4. The independent reviewer checks omissions, changes in meaning, named
   entities, modal force, exceptions and citation references. Reject
   questionable pairs with a reason. The contributor can save a revised draft.
5. A separately assigned rights approver records the license evidence
   and permitted uses. A reviewed pair becomes export-eligible only
   when commercial and applicable training or evaluation rights are
   approved and the source remains active. Machine drafts and synthetic
   fixtures stay out of training and reference snapshots.

Use original or explicitly authorized public material. Keep tenant
policies, real personal data and credentials out of corpus contributions.
Record drafted, imported, reviewed and training-eligible counts separately.
