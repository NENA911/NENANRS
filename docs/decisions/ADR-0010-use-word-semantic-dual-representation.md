# ADR-0010: Maintain Word and Semantic Document Representations

## Status

Accepted

## Context

NENA contributors and editors use Microsoft Word. It is not realistic to require IETF-style Markdown/Git-native authoring for NENA standards.

At the same time, the Workspace needs semantic traceability, references, contribution linkage, consistency checking, and future automation.

## Decision

Maintain both:

- Word document representation as the familiar editing/publication artifact
- semantic representation as the structured equivalent used for linkage, validation, search, traceability, and automation

The semantic representation must preserve the actual words, punctuation, tables, references, and relationships of the Word document. It is not merely a summary.

## Consequences

The system must support semantic equivalence checking between Word and the semantic representation.

Word remains the primary editor. Semantic-side edits should initially be constrained to operations that can be reliably rendered back into Word.

DOCX processing and tracked-change merge reconstruction become major prototype risks.
