# Glycan Structure Explorer

Linkage-level triage of existing carbohydrate binders in the Protein Data Bank.

Built in one day at **Codex BioLab** (OpenAI, New York, December 8 2026) as my
component of **GlycanPrint**, a team project that placed 2nd in the Molecular design track.

## The question

Pathogen surfaces are coated in glycans, and those coats differ between species
and strains. A panel of linkage-specific binders could in principle fingerprint a
pathogen the way twenty STR loci fingerprint a person.

Before designing any new binders, we wanted to know what already exists. The
premise we were testing: the sugar linkages which make bacteria distinctive
are precisely the ones with no natural binder, so the panel cannot be assembled by
purchasing. This tool checks whether that is true, and by how much.

Target: the arabinan terminal motifs of mycobacterial lipoarabinomannan, the
tuberculosis diagnostic epitope.

## What it does

Takes a deposited glycan structure, breaks it into its component sugars and its
individual glycosidic bonds, and for each one asks what else in the PDB contains it.

1. **Component search.** Queries the RCSB Search API for every PDB entry containing
   each chemical component ID, counting non-polymer occurrences separately from
   occurrences inside a branched oligosaccharide.
2. **Linkage search.** Filters on the exact donor and acceptor atoms recorded in
   `pdbx_entity_branch_link`, so a hit is the real bond rather than a structure that
   happens to contain the sugar somewhere.
3. **Protein classification.** Sorts each entry into enzyme, lectin or CBM, transport
   protein, or incidental, using EC number presence plus keyword matching on entity
   names. Antibodies are flagged separately.
4. **ΔSASA ranking.** Scores how much solvent-accessible surface area the linked
   sugars lose in the deposited complex, holding the glycan in its deposited
   conformation. Reports the median across complete modeled copies with the range;
   incomplete copies are excluded. High ΔSASA means the protein encloses the chain,
   which is what a linkage reader has to do.
5. **3D inspection.** Opens any entry in Mol* with the two linked sugars highlighted,
   donor and acceptor in different colors, and switches between copies of the linkage
   within the same structure.

Reference structures: **7T1X** (Fab A194-01 with a synthetic Ara6-Man
heptasaccharide epitope) and **7T1W** (Fab A194-01 with the Ara4 tetrasaccharide).

## Result

| Component | Sugar | PDB entries |
|---|---|---|
| MAN | α-D-mannopyranose | 4,995 |
| BXY | α-D-arabinofuranose | 9 |
| BXX | β-D-arabinofuranose | 7 |

5,004 unique entries after deduplication.

Of the entries containing arabinofuranose and scored across the four linkages in
7T1X, **three are enzymes, five are antibodies, and none is a lectin or a
carbohydrate-binding module.** Mannose, by contrast, returns thousands of entries
dense with lectins.

Ranked by ΔSASA, highest first:

| Rank | PDB | ΔSASA (Å²) | Class | Protein |
|---|---|---|---|---|
| 1 | 7BVG | 392.2 | Enzyme | Arabinosyltransferase EmbA-EmbB-AcpM2, *M. smegmatis* |
| 2 | 7BVH | 375.2 | Enzyme | Arabinosyltransferase EmbC2-AcpM2, *M. smegmatis* |
| 3 | 7T1W | 329.6 | Antibody | Fab A194-01 |
| 4 | 8IC1 | 272.6 | Enzyme | endo-α-D-arabinanase EndoMA1 D51N |
| 5 | 3HNT | 205.1 | Antibody | CS-35 Fab |
| 6 | 7T1X | 202.1 | Antibody | Fab A194-01 |
| 7 | 3HNV | 147.0 | Antibody | CS-35 Fab |
| 8 | 3HNS | 131.8 | Antibody | CS-35 Fab |

### What this means for the panel

The borrow list is eight entries long, so most of the panel has to be designed
rather than sourced. And where something does exist to borrow from, it is an enzyme
or an antibody, not a lectin. That matters for scaffold choice: for arabinan
linkages, nature's reader is a catalytic groove or an immunoglobulin fold.

8IC1 is the most immediately useful template, a catalytically inactivated
arabinanase mutant caught holding an arabinooligosaccharide in its groove.

## Limitations

- **Burial is geometry, not affinity.** ΔSASA says how enclosed a sugar is in a
  deposited complex. It is not a binding constant and does not imply one.
- **Per-copy variance is large.** The same linkage in the same crystal can differ
  several-fold between chains (77 to 327 Å² in one case), which is why scores are
  medians with ranges rather than point values.
- **Occurrence is not specific binding.** A sugar appearing in a structure does not
  establish that the protein binds that sugar specifically.
- **Classification is heuristic.** EC numbers plus entity-name keywords, not curated
  annotation. Antibodies in particular needed separate flagging.
- **The PDB is ascertainment-biased.** Absence of a linkage here means nobody has
  solved a structure with it, not that no binder could exist.

## Built with

OpenAI Codex, Rosalind Workbench, and Sites, with the RCSB Search and Data APIs and
the Mol* viewer. Compute credits from Modal.

## GlycanPrint, the full team project

Aseah Khan (NYU) · Austin Seamann (Rutgers) · Colin Kalicki (Columbia) ·
Etowah Adams (Columbia)

This repository covers the binder triage component. The team went on to generate and
curate de novo binder designs, and found that co-folding model confidence metrics
disagreed with design quality and were poorly calibrated, which is the project's
central negative result.

## Data sources

RCSB Protein Data Bank (Search API, Data API, Chemical Component Dictionary) and
Mol*. All structures are public deposited data.
