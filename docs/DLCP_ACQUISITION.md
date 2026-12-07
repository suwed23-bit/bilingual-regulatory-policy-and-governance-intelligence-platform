# Dhivehi Language Corpus Project acquisition plan

Start with the Education Act as the strongest same-publisher legal pair and
screen Tatoeba as a small general-language source. Obtain a written
document-level rights decision before acquiring either source. Reserve
independent legal and general-language document families before creating
training material. The current register has ten pending candidates and two
denied sources. No pairs have been acquired or accepted.

## Prioritized source register

| Priority | Source and verified evidence | Count and cost | Reviewer decision and acquisition method |
| --- | --- | --- | --- |
| First legal | The Ministry labels both texts Act 24/2020. Its index dates the Dhivehi posting to 16 August 2021 and the English posting to 20 February 2022. The English title identifies a functional translation. [Ministry index](https://www.education.gov.mv/en/laws-and-regulations?t=laws) · [Dhivehi edition](https://www.education.gov.mv/storage/files/resources/Education_Act_1_.pdf) · [English edition](https://www.education.gov.mv/storage/files/resources/English_translation_of_Education_Act.pdf) | 34 Dhivehi PDF pages and 28 English PDF pages. Aligned pair count unverified. Public access, with review cost unquoted. | Rights approver to verify official status, matched amendment coverage and terms with the Ministry. After approval, acquire the two PDFs from the Ministry and align by section, subsection and page within one document family. |
| First general | Tatoeba lists Dhivehi as `div` and English as `eng`. Its default textual sentence license is CC BY 2.0 France, with author attribution. [Language counts](https://tatoeba.org/en/stats/sentences_by_language) · [License guidance](https://en.wiki.tatoeba.org/articles/show/using-the-tatoeba-corpus) · [Download interface](https://tatoeba.org/en/downloads) | The public statistics showed 58 Dhivehi sentences. Direct English link count and usable pair count are unverified. Public access, with review cost unquoted. | Rights approver to verify each sentence's license and attribution evidence. After approval, capture only directly linked `div`/ `eng` text records, with stable IDs and the recorded link. A bilingual reviewer checks Thaana, author provenance, naturalness and alignment. Exclude indirect links, audio and personally identifying entries. Group linked and near-duplicate sentences before assigning splits. |
| Second legal | WIPO labels its bilingual Constitution record as the 2008 edition. The Attorney General publishes an English functional translation. The Majlis lists a distinct Dhivehi consolidation dated 25 November 2025. [WIPO 2008 record](https://www.wipo.int/wipolex/en/legislation/details/8809) · [Attorney General English PDF](https://www.agoffice.gov.mv/files/English-constitution.pdf) · [Majlis index](https://majlis.gov.mv/en/secretariate/regulations?page=1) | Pair count unverified. Public access, with review cost unquoted. | Rights approver to verify that both copies describe the same amendments and confirm the English edition's official status. Acquire a matched pair from the verified publisher. Keep all constitutional editions and amendments in one family. |
| Secondary official publications | The Majlis lists standing orders and the Parliamentary Privileges and Powers Act 5/2013. [Majlis publications](https://majlis.gov.mv/en/secretariate/regulations?page=1) | No matched pair count. Permission and review costs unquoted. | Request counterpart editions and publisher confirmation. Acquire individual approved statutes or standing orders only after matching dates and numbering. |
| Secondary unofficial translations | The law portal labels its English Judicature Act 22/2010 an unofficial translation. The Labour Relations Authority labels its Employment Act 2/2008 English edition unofficial and describes it as amended. [Judicature Act cover](https://old.mvlaw.gov.mv/pdf/ganoon/chapterI/22-2010eng.pdf#page=1) · [Employment Act index](https://lra.gov.mv/laws/) | Pair counts unverified. Permissions and review costs unquoted. | Obtain the matching Dhivehi statute, amendment inventory and explicit authority from the English rightsholder. The acquisition scope covers statutes. Exclude case files and personal records. |
| Secondary corpus | Alakxender's legal-text card declares CC BY 4.0 and reports 56,556 pairs across 200 source laws. The second Alakxender legal corpus needs a reliable versioned card and source inventory. [Legal-text card](https://huggingface.co/datasets/alakxender/dhivehi-legal-text-parallel) · [Second dataset listing](https://huggingface.co/datasets/alakxender/dv-en-legal-translations) · [CC BY 4.0 terms](https://creativecommons.org/licenses/by/4.0/legalcode.en) | Publisher-reported counts only. Verified accepted pairs 0. License and review costs unquoted. | Ask the maintainer for originating documents, edition IDs, translation method and chain of rights. Approve at document-version level. Acquire only the cleared subset and record attribution and changes. |
| Terminology only | The Radheef app is a lead to the dictionary. [Public listing](https://apps.apple.com/us/app/dhivehi-bahuge-radheef/id1610902373) | No approved glossary entries. Terms and reviewer cost unquoted. | Identify the authoritative publisher and edition. Request explicit extraction and reuse rights. Use cleared terms for glossary development and exclude dictionary entries from the legal-reference pair count. |
| Original material | Commission original policy-style scenarios and general passages with separate authors, translators and reviewers. | Start with 25–50 pairs per batch. Obtain a written quote before commissioning. | Confirm commercial training and evaluation rights, permitted retention, redistribution terms and attribution in writing. Split whole commissioned document families before drafting or reviewing held-out texts. |
| Exclude | Neobe labels access research-only, prohibits redistribution and identifies generated English. Nau SFT describes mixed underlying rights and noncommercial research use. [Neobe card](https://huggingface.co/datasets/Neobe/dhivehi-english-parallel-corpus/blob/main/README.md) · [Nau SFT card](https://huggingface.co/datasets/nau-ai/nau-sft) | Zero pairs eligible for the commercial pilot. | Leave denied in the registry. Exclude generated targets from qualified human references. |

WIPO Lex identifies Act 23/2010 through the 2024 amendment in Dhivehi and
supplies an English translation of the earlier 2010 text. Section 6(b) of
that earlier English text describes official legislation and official
translations. The rights reviewer should record the operative Dhivehi
provision and how it applies to each exact edition and each proposed use.
Record a separate decision for an unofficial or functional translation
where its status is uncertain. [WIPO Lex copyright law](https://www.wipo.int/wipolex/en/legislation/details/22831)

## Approvals and first review batch

1. Nominate an acquisition operator, a rights approver qualified to review
   Maldivian source and translation rights, and a bilingual legal reviewer
   independent of the person who translated or aligned the reference.
   Assign a second qualified reviewer to resolve disagreement on held-out
   legal cases. Give benchmark reference access only to evaluators and the
   people preparing and adjudicating references.
2. For each edition, record publisher, source URL, publication and retrieval
   dates, Act or edition identifier, amendments, original and translation
   status, rightsholder and decision evidence. Record separate decisions
   for acquisition, commercial training, evaluation, redistribution,
   attribution and hosted processing. The current registry expects
   document-version coverage, dataset and underlying licenses, provenance,
   evidence and reviewer, plus Boolean permissions for training,
   evaluation, commercial use and redistribution.
3. Start with up to 25–50 pairs across one cleared legal edition and one
   cleared general source if available. Record the source hash and both
   sides' clause or sentence identifiers. As a planning assumption,
   3–5 minutes of bilingual review per pair is about 75–250 reviewer
   minutes per batch, excluding rights work, translation and adjudication.
   Ask the reviewer to confirm capacity and price before commissioning.
4. Reserve independent legal and general families before alignment and
   deduplication. Freeze at least 20 qualified legal references per
   direction and a distinct general set. Inspect modality, negation,
   conditions, numbers, names, omissions and cross-references. Keep
   machine-assisted drafts explicitly labeled. If only one legal family
   clears, acquire a second independent family or commission suitable
   original material before training. Keep the pilot under 1,000
   training and validation pairs.

Use [the permission drafts](DLCP_PERMISSION_DRAFTS.md) to request edition
and rights evidence. The owner chooses recipients and sends any request.
Acquisition begins after the rights decision and a separate owner approval
for the exact source set.

## Acquisition workflow after approval

Store publisher originals in a private directory outside Git. Capture
immutable bytes, retrieval time, license and permission evidence, and
SHA-256 per original. Preserve document family, edition, both-language
page labels and clause or sentence IDs. Keep source strings immutable.
Place only approved text in the private JSONL pipeline.

Use the existing CLI. Supply source and destination paths from the
private workspace and keep the generated snapshot together.

```sh
python3 -B language-engine/corpus.py validate --registry "$DLCP_REGISTRY"
python3 -B language-engine/corpus.py align --registry "$DLCP_REGISTRY" --english "$DLCP_ENGLISH" --dhivehi "$DLCP_DHIVEHI" --output "$DLCP_ALIGNED"
python3 -B language-engine/corpus.py build --registry "$DLCP_REGISTRY" --input "$DLCP_ALIGNED/aligned.jsonl" --output "$DLCP_SNAPSHOT" --freeze
```

Report document and version counts, raw and matched pairs, actual accepted
pairs, quarantine reasons, train/validation/test counts, and snapshot hashes.
Record the exact source revision and attribution manifest alongside each
export. Keep private originals and handoff materials available for authorized
review. If rights change, stop distribution of affected exports and
invalidate the snapshot before any training or evaluation reuse. Authorize
retention and retraining decisions separately.

## Model and compute approval

The strongest mT5-small weight candidate is `model.safetensors` in
conversion commit `ac245b7b0958fe4b841d4a8d606664045eaee9a8`. The commit
names verified parent `73fb5dbe4756edadc8fbe8c769b0a109493acf7a` and
adds the conversion artifact and its storage rule. Its published pointer
is **1,200,729,608 bytes** with SHA-256
`221c1cf081d4b8d4da8c9e6b8070c6b2f4d601213e64f90723155ec923d8124d`.
The upstream declares Apache 2.0. The published conversion metadata
establishes an artifact candidate. Local bytes and tensor equivalence
remain unverified. The conversion commit has a separate upstream parent. [Conversion commit and pointer](https://huggingface.co/google/mt5-small/commit/ac245b7b0958fe4b841d4a8d606664045eaee9a8) · [Artifact listing](https://huggingface.co/google/mt5-small/blob/ac245b7b0958fe4b841d4a8d606664045eaee9a8/model.safetensors) · [Upstream card](https://huggingface.co/google/mt5-small)

If approved, acquire only explicitly named SafeTensors and local config
and tokenizer files at that immutable revision. Verify the published
SHA-256 and byte length, individually hash auxiliary files, compare the
config and tokenizer to the parent, and inspect the tensor schema and
shape compatibility offline. Require the license and model provenance
record before pilot execution. Exclude pickle, arbitrary repository
executables, and mutable pull-request refs. A second conversion may share
a model name while publishing a different file checksum. Keep ByT5-small
as the separately reviewed fallback. [ByT5-small card](https://huggingface.co/google/byt5-small)

This Codespace exposed two CPUs, about 7.8 GiB total RAM and about 36 GiB
free under `/tmp` at inspection. The checked Python environment uses CPU
PyTorch. Reserve **at least 5 GiB** writable disk for approved base assets
and pilot outputs, with an approved GPU near **16 GiB VRAM**. The training
preflight requires 14 GiB device memory and caps the Torch allocator at
12 GiB or 90% of device memory, whichever is lower. Treat these as
configuration limits until measured with real data. Use the existing
200-step, two-hour, USD 0 cloud ceiling. Prefer an already available
approved local GPU. Colab's free GPU capacity and runtime are variable.
Hosted processing additionally requires source rights that cover it and
owner approval of the environment. [Colab FAQ](https://research.google.com/colaboratory/faq.html)

## Corpus Studio boundary

Use the private CLI to get the first real source set into review. After a
separate implementation approval, add a small `/corpus` module with
rights decisions, bilingual pair revisions and queue, snapshot export
and audit. Defer UI work until the first source is cleared and review
roles and snapshot invalidation are agreed. The first fitted checkpoint
and frozen comparative evaluation remain the PLE 0.2 milestone.
