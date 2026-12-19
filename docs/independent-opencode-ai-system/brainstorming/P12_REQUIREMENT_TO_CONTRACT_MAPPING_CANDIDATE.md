# P12 — Requirement-to-Contract Mapping (Candidate Pass)

**Status:** Draft candidate mapping; requires requirement-by-requirement review.  
**Source:** P1 requirements catalog and current P12 crosswalk.  
**Scope:** All 90 requirements in Session 2.  
**Important:** The C-IDs below are candidate contract-family associations based on the requirement category and target component. They are not yet approved exact schema dependencies. No endpoint, payload field or protocol guarantee is inferred. Test IDs and evidence IDs are deliberately unassigned until the test catalog is authored.

## 1. Mapping rules

1. Every P1 requirement must map to one or more contract families C-001..C-035, or be explicitly marked as requiring a new contract.
2. A contract family association is not proof that the contract schema is complete or tested.
3. Requirements may legitimately depend on multiple contracts, especially security, persistence, egress, audit and lifecycle requirements.
4. The requirement's acceptance statement remains authoritative in P1.
5. Contract IDs must be reviewed against the exact requirement statement, not assigned solely by category in the final pass.
6. A missing contract is a design gap, not a reason to weaken or remove a requirement.
7. Stable test IDs and evidence IDs are assigned in separate canonical catalogs; no placeholder is treated as an executed test.
8. No coding, live integration or owner-only action is authorized by this mapping.

## 2. Candidate mapping matrix

| Requirement ID | Journey | Candidate contract families | Test case IDs | Evidence artifact IDs | Status |
|---|---|---|---|---|---|
| FR-CON-001 | J01 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-CON-002 | J01 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-CON-003 | J01,J13 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-CON-004 | J01,J16 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-CON-005 | J01,J16 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-CON-006 | J13 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-001 | J02,J03,J05 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-002 | J02,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-003 | J02,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-004 | J02,J06,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-005 | J02,J06 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-006 | J06,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-007 | J06,J19 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-SES-008 | J06,J12 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-001 | J02,J03 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-002 | J03 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-003 | J03,J04 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-004 | J03,J04 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-005 | J03 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-006 | J03,J10 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-007 | J04,J15 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-INT-008 | J03,J12 | C-015, C-021, C-023, C-026, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-001 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-002 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-003 | J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-004 | J07,J14 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-005 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-006 | J06,J13 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-007 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-WRK-008 | J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-001 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-002 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-003 | J08,J09 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-004 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-005 | J08,J15 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MEM-006 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-KNW-001 | J04,J08,J15 | C-021, C-022, C-023, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-FIL-001 | J09 | C-017, C-018, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-FIL-002 | J09 | C-017, C-018, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-FIL-003 | J09 | C-017, C-018, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-FIL-004 | J09 | C-017, C-018, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-001 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-002 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-003 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-004 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-005 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-006 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-007 | J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-PRV-008 | J15 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-001 | J10 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-002 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-003 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-004 | J10 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-005 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-TOL-006 | J15 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MCP-001 | J10,J15 | C-020, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-MCP-002 | J10 | C-020, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-AUT-001 | J10,J14 | C-003, C-012, C-026, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-AUT-002 | J14 | C-003, C-012, C-026, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-ADM-001 | J16 | C-028, C-029, C-030, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-ADM-002 | J16 | C-028, C-029, C-030, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-OPS-001 | J13 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-OPS-002 | J17 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-OPS-003 | J17 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-OPS-004 | J18 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-OPS-005 | J18 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-REL-001 | J19 | C-026, C-030, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-REL-002 | J19 | C-026, C-030, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| FR-REL-003 | J19 | C-026, C-030, C-031 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-SEC-001 | Security | C-003, C-012, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-SEC-002 | Security | C-003, C-012, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-SEC-003 | Security | C-003, C-012, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-SEC-004 | Security | C-003, C-012, C-023, C-026, C-028 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-PRV-001 | Privacy | C-021, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-PRV-002 | Privacy | C-021, C-023, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-REL-001 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-REL-002 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-REL-003 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-COST-001 | Cost | C-016, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-COST-002 | Cost | C-016, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-COMP-001 | Compatibility | C-001, C-002, C-004, C-005, C-009, C-011, C-013, C-014, C-017, C-019 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-COMP-002 | Compatibility | C-001, C-002, C-004, C-005, C-009, C-011, C-013, C-014, C-017, C-019 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-PERF-001 | Performance | C-008, C-015, C-016, C-029, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-PERF-002 | Performance | C-008, C-015, C-016, C-029, C-034 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-UX-001 | Usability | C-001, C-004, C-005, C-009, C-010, C-011, C-012, C-013, C-014, C-032, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-UX-002 | Usability | C-001, C-004, C-005, C-009, C-010, C-011, C-012, C-013, C-014, C-032, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-MNT-001 | Maintainability | C-015, C-016, C-025, C-028, C-030, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-MNT-002 | Maintainability | C-015, C-016, C-025, C-028, C-030, C-033 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-EVD-001 | Verifiability | C-026, C-030 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |
| NFR-DR-001 | Recoverability | C-025, C-027, C-035 | UNASSIGNED | UNASSIGNED | Candidate mapping; review required |

## 3. Coverage checks

- Source requirements expected: 90 unique IDs (69 FR + 21 NFR).
- Candidate mapping rows generated: 90.
- Every source ID has at least one candidate C-ID by requirement family.
- No stable test-case IDs have been assigned in this draft.
- No evidence artifact IDs have been assigned in this draft.
- Candidate mappings require manual semantic review and exact contract ownership/version assignment.
- Requirements that depend on the exact pinned OpenCode build remain conditional on P2 owner-side version capture.

## 4. Required next refinement

For every row:
- Verify each candidate C-ID against the requirement's full acceptance statement.
- Remove irrelevant contract associations and add missing ones.
- Record contract owner/source/version and exact status.
- Identify cross-contract transaction, authorization and data lifecycle boundaries.
- Assign stable test-case IDs for positive, negative and boundary cases.
- Assign evidence artifact IDs and map them to P10 quality gates and P11 release gates.
- Mark row reviewed only after a second pass confirms no orphan requirement or orphan contract.

## 5. Exit criteria

- [ ] 90/90 requirement rows reviewed individually.
- [ ] No requirement without a relevant contract.
- [ ] No contract association without rationale.
- [ ] New contract families added where justified and registered in the canonical inventory.
- [ ] Every requirement mapped to stable test IDs and evidence artifact IDs.
- [ ] Crosswalk updated and fetched back after all corrections.

**Current exit status: NOT MET.** This is an initial candidate mapping, not a completed contract traceability matrix.

## 6. Explicit non-actions

No application source code, tests, migrations, database, original session, app, server, provider account, credentials, MCP, staging or production resource was changed. No live inference, PR merge or deployment occurred.
