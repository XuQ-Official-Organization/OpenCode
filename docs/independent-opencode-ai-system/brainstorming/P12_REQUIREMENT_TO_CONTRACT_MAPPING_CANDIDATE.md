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
| FR-CON-001 | J01 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-001-POS<br>TC-CON-001-NEG<br>TC-CON-001-BND | EV-CON-001-POS<br>EV-CON-001-NEG<br>EV-CON-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-CON-002 | J01 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-002-POS<br>TC-CON-002-NEG<br>TC-CON-002-BND | EV-CON-002-POS<br>EV-CON-002-NEG<br>EV-CON-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-CON-003 | J01,J13 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-003-POS<br>TC-CON-003-NEG<br>TC-CON-003-BND | EV-CON-003-POS<br>EV-CON-003-NEG<br>EV-CON-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-CON-004 | J01,J16 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-004-POS<br>TC-CON-004-NEG<br>TC-CON-004-BND | EV-CON-004-POS<br>EV-CON-004-NEG<br>EV-CON-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-CON-005 | J01,J16 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-005-POS<br>TC-CON-005-NEG<br>TC-CON-005-BND | EV-CON-005-POS<br>EV-CON-005-NEG<br>EV-CON-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-CON-006 | J13 | C-001, C-002, C-003, C-006, C-009, C-010, C-012, C-031 | TC-CON-006-POS<br>TC-CON-006-NEG<br>TC-CON-006-BND | EV-CON-006-POS<br>EV-CON-006-NEG<br>EV-CON-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-001 | J02,J03,J05 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-001-POS<br>TC-SES-001-NEG<br>TC-SES-001-BND | EV-SES-001-POS<br>EV-SES-001-NEG<br>EV-SES-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-002 | J02,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-002-POS<br>TC-SES-002-NEG<br>TC-SES-002-BND | EV-SES-002-POS<br>EV-SES-002-NEG<br>EV-SES-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-003 | J02,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-003-POS<br>TC-SES-003-NEG<br>TC-SES-003-BND | EV-SES-003-POS<br>EV-SES-003-NEG<br>EV-SES-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-004 | J02,J06,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-004-POS<br>TC-SES-004-NEG<br>TC-SES-004-BND | EV-SES-004-POS<br>EV-SES-004-NEG<br>EV-SES-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-005 | J02,J06 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-005-POS<br>TC-SES-005-NEG<br>TC-SES-005-BND | EV-SES-005-POS<br>EV-SES-005-NEG<br>EV-SES-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-006 | J06,J13 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-006-POS<br>TC-SES-006-NEG<br>TC-SES-006-BND | EV-SES-006-POS<br>EV-SES-006-NEG<br>EV-SES-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-007 | J06,J19 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-007-POS<br>TC-SES-007-NEG<br>TC-SES-007-BND | EV-SES-007-POS<br>EV-SES-007-NEG<br>EV-SES-007-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-SES-008 | J06,J12 | C-004, C-005, C-006, C-007, C-008, C-009, C-010, C-033 | TC-SES-008-POS<br>TC-SES-008-NEG<br>TC-SES-008-BND | EV-SES-008-POS<br>EV-SES-008-NEG<br>EV-SES-008-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-001 | J02,J03 | C-015, C-021, C-023, C-026, C-034 | TC-INT-001-POS<br>TC-INT-001-NEG<br>TC-INT-001-BND | EV-INT-001-POS<br>EV-INT-001-NEG<br>EV-INT-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-002 | J03 | C-015, C-021, C-023, C-026, C-034 | TC-INT-002-POS<br>TC-INT-002-NEG<br>TC-INT-002-BND | EV-INT-002-POS<br>EV-INT-002-NEG<br>EV-INT-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-003 | J03,J04 | C-015, C-021, C-023, C-026, C-034 | TC-INT-003-POS<br>TC-INT-003-NEG<br>TC-INT-003-BND | EV-INT-003-POS<br>EV-INT-003-NEG<br>EV-INT-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-004 | J03,J04 | C-015, C-021, C-023, C-026, C-034 | TC-INT-004-POS<br>TC-INT-004-NEG<br>TC-INT-004-BND | EV-INT-004-POS<br>EV-INT-004-NEG<br>EV-INT-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-005 | J03 | C-015, C-021, C-023, C-026, C-034 | TC-INT-005-POS<br>TC-INT-005-NEG<br>TC-INT-005-BND | EV-INT-005-POS<br>EV-INT-005-NEG<br>EV-INT-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-006 | J03,J10 | C-015, C-021, C-023, C-026, C-034 | TC-INT-006-POS<br>TC-INT-006-NEG<br>TC-INT-006-BND | EV-INT-006-POS<br>EV-INT-006-NEG<br>EV-INT-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-007 | J04,J15 | C-015, C-021, C-023, C-026, C-034 | TC-INT-007-POS<br>TC-INT-007-NEG<br>TC-INT-007-BND | EV-INT-007-POS<br>EV-INT-007-NEG<br>EV-INT-007-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-INT-008 | J03,J12 | C-015, C-021, C-023, C-026, C-034 | TC-INT-008-POS<br>TC-INT-008-NEG<br>TC-INT-008-BND | EV-INT-008-POS<br>EV-INT-008-NEG<br>EV-INT-008-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-001 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-001-POS<br>TC-WRK-001-NEG<br>TC-WRK-001-BND | EV-WRK-001-POS<br>EV-WRK-001-NEG<br>EV-WRK-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-002 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-002-POS<br>TC-WRK-002-NEG<br>TC-WRK-002-BND | EV-WRK-002-POS<br>EV-WRK-002-NEG<br>EV-WRK-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-003 | J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-003-POS<br>TC-WRK-003-NEG<br>TC-WRK-003-BND | EV-WRK-003-POS<br>EV-WRK-003-NEG<br>EV-WRK-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-004 | J07,J14 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-004-POS<br>TC-WRK-004-NEG<br>TC-WRK-004-BND | EV-WRK-004-POS<br>EV-WRK-004-NEG<br>EV-WRK-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-005 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-005-POS<br>TC-WRK-005-NEG<br>TC-WRK-005-BND | EV-WRK-005-POS<br>EV-WRK-005-NEG<br>EV-WRK-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-006 | J06,J13 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-006-POS<br>TC-WRK-006-NEG<br>TC-WRK-006-BND | EV-WRK-006-POS<br>EV-WRK-006-NEG<br>EV-WRK-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-007 | J06,J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-007-POS<br>TC-WRK-007-NEG<br>TC-WRK-007-BND | EV-WRK-007-POS<br>EV-WRK-007-NEG<br>EV-WRK-007-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-WRK-008 | J07 | C-003, C-008, C-014, C-024, C-026, C-031, C-034 | TC-WRK-008-POS<br>TC-WRK-008-NEG<br>TC-WRK-008-BND | EV-WRK-008-POS<br>EV-WRK-008-NEG<br>EV-WRK-008-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-001 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-001-POS<br>TC-MEM-001-NEG<br>TC-MEM-001-BND | EV-MEM-001-POS<br>EV-MEM-001-NEG<br>EV-MEM-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-002 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-002-POS<br>TC-MEM-002-NEG<br>TC-MEM-002-BND | EV-MEM-002-POS<br>EV-MEM-002-NEG<br>EV-MEM-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-003 | J08,J09 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-003-POS<br>TC-MEM-003-NEG<br>TC-MEM-003-BND | EV-MEM-003-POS<br>EV-MEM-003-NEG<br>EV-MEM-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-004 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-004-POS<br>TC-MEM-004-NEG<br>TC-MEM-004-BND | EV-MEM-004-POS<br>EV-MEM-004-NEG<br>EV-MEM-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-005 | J08,J15 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-005-POS<br>TC-MEM-005-NEG<br>TC-MEM-005-BND | EV-MEM-005-POS<br>EV-MEM-005-NEG<br>EV-MEM-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MEM-006 | J08 | C-021, C-023, C-024, C-026, C-027, C-035 | TC-MEM-006-POS<br>TC-MEM-006-NEG<br>TC-MEM-006-BND | EV-MEM-006-POS<br>EV-MEM-006-NEG<br>EV-MEM-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-KNW-001 | J04,J08,J15 | C-021, C-022, C-023, C-035 | TC-KNW-001-POS<br>TC-KNW-001-NEG<br>TC-KNW-001-BND | EV-KNW-001-POS<br>EV-KNW-001-NEG<br>EV-KNW-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-FIL-001 | J09 | C-017, C-018, C-023, C-027, C-035 | TC-FIL-001-POS<br>TC-FIL-001-NEG<br>TC-FIL-001-BND | EV-FIL-001-POS<br>EV-FIL-001-NEG<br>EV-FIL-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-FIL-002 | J09 | C-017, C-018, C-023, C-027, C-035 | TC-FIL-002-POS<br>TC-FIL-002-NEG<br>TC-FIL-002-BND | EV-FIL-002-POS<br>EV-FIL-002-NEG<br>EV-FIL-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-FIL-003 | J09 | C-017, C-018, C-023, C-027, C-035 | TC-FIL-003-POS<br>TC-FIL-003-NEG<br>TC-FIL-003-BND | EV-FIL-003-POS<br>EV-FIL-003-NEG<br>EV-FIL-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-FIL-004 | J09 | C-017, C-018, C-023, C-027, C-035 | TC-FIL-004-POS<br>TC-FIL-004-NEG<br>TC-FIL-004-BND | EV-FIL-004-POS<br>EV-FIL-004-NEG<br>EV-FIL-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-001 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-001-POS<br>TC-PRV-001-NEG<br>TC-PRV-001-BND | EV-PRV-001-POS<br>EV-PRV-001-NEG<br>EV-PRV-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-002 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-002-POS<br>TC-PRV-002-NEG<br>TC-PRV-002-BND | EV-PRV-002-POS<br>EV-PRV-002-NEG<br>EV-PRV-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-003 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-003-POS<br>TC-PRV-003-NEG<br>TC-PRV-003-BND | EV-PRV-003-POS<br>EV-PRV-003-NEG<br>EV-PRV-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-004 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-004-POS<br>TC-PRV-004-NEG<br>TC-PRV-004-BND | EV-PRV-004-POS<br>EV-PRV-004-NEG<br>EV-PRV-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-005 | J11,J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-005-POS<br>TC-PRV-005-NEG<br>TC-PRV-005-BND | EV-PRV-005-POS<br>EV-PRV-005-NEG<br>EV-PRV-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-006 | J11 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-006-POS<br>TC-PRV-006-NEG<br>TC-PRV-006-BND | EV-PRV-006-POS<br>EV-PRV-006-NEG<br>EV-PRV-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-007 | J12 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-007-POS<br>TC-PRV-007-NEG<br>TC-PRV-007-BND | EV-PRV-007-POS<br>EV-PRV-007-NEG<br>EV-PRV-007-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-PRV-008 | J15 | C-014, C-015, C-016, C-023, C-028, C-029, C-033, C-034 | TC-PRV-008-POS<br>TC-PRV-008-NEG<br>TC-PRV-008-BND | EV-PRV-008-POS<br>EV-PRV-008-NEG<br>EV-PRV-008-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-001 | J10 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-001-POS<br>TC-TOL-001-NEG<br>TC-TOL-001-BND | EV-TOL-001-POS<br>EV-TOL-001-NEG<br>EV-TOL-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-002 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-002-POS<br>TC-TOL-002-NEG<br>TC-TOL-002-BND | EV-TOL-002-POS<br>EV-TOL-002-NEG<br>EV-TOL-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-003 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-003-POS<br>TC-TOL-003-NEG<br>TC-TOL-003-BND | EV-TOL-003-POS<br>EV-TOL-003-NEG<br>EV-TOL-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-004 | J10 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-004-POS<br>TC-TOL-004-NEG<br>TC-TOL-004-BND | EV-TOL-004-POS<br>EV-TOL-004-NEG<br>EV-TOL-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-005 | J10,J14 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-005-POS<br>TC-TOL-005-NEG<br>TC-TOL-005-BND | EV-TOL-005-POS<br>EV-TOL-005-NEG<br>EV-TOL-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-TOL-006 | J15 | C-011, C-012, C-018, C-020, C-023, C-026, C-028, C-033 | TC-TOL-006-POS<br>TC-TOL-006-NEG<br>TC-TOL-006-BND | EV-TOL-006-POS<br>EV-TOL-006-NEG<br>EV-TOL-006-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MCP-001 | J10,J15 | C-020, C-023, C-026, C-028 | TC-MCP-001-POS<br>TC-MCP-001-NEG<br>TC-MCP-001-BND | EV-MCP-001-POS<br>EV-MCP-001-NEG<br>EV-MCP-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-MCP-002 | J10 | C-020, C-023, C-026, C-028 | TC-MCP-002-POS<br>TC-MCP-002-NEG<br>TC-MCP-002-BND | EV-MCP-002-POS<br>EV-MCP-002-NEG<br>EV-MCP-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-AUT-001 | J10,J14 | C-003, C-012, C-026, C-031 | TC-AUT-001-POS<br>TC-AUT-001-NEG<br>TC-AUT-001-BND | EV-AUT-001-POS<br>EV-AUT-001-NEG<br>EV-AUT-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-AUT-002 | J14 | C-003, C-012, C-026, C-031 | TC-AUT-002-POS<br>TC-AUT-002-NEG<br>TC-AUT-002-BND | EV-AUT-002-POS<br>EV-AUT-002-NEG<br>EV-AUT-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-ADM-001 | J16 | C-028, C-029, C-030, C-031 | TC-ADM-001-POS<br>TC-ADM-001-NEG<br>TC-ADM-001-BND | EV-ADM-001-POS<br>EV-ADM-001-NEG<br>EV-ADM-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-ADM-002 | J16 | C-028, C-029, C-030, C-031 | TC-ADM-002-POS<br>TC-ADM-002-NEG<br>TC-ADM-002-BND | EV-ADM-002-POS<br>EV-ADM-002-NEG<br>EV-ADM-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-OPS-001 | J13 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | TC-OPS-001-POS<br>TC-OPS-001-NEG<br>TC-OPS-001-BND | EV-OPS-001-POS<br>EV-OPS-001-NEG<br>EV-OPS-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-OPS-002 | J17 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | TC-OPS-002-POS<br>TC-OPS-002-NEG<br>TC-OPS-002-BND | EV-OPS-002-POS<br>EV-OPS-002-NEG<br>EV-OPS-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-OPS-003 | J17 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | TC-OPS-003-POS<br>TC-OPS-003-NEG<br>TC-OPS-003-BND | EV-OPS-003-POS<br>EV-OPS-003-NEG<br>EV-OPS-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-OPS-004 | J18 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | TC-OPS-004-POS<br>TC-OPS-004-NEG<br>TC-OPS-004-BND | EV-OPS-004-POS<br>EV-OPS-004-NEG<br>EV-OPS-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-OPS-005 | J18 | C-024, C-025, C-026, C-027, C-028, C-029, C-030, C-033, C-034, C-035 | TC-OPS-005-POS<br>TC-OPS-005-NEG<br>TC-OPS-005-BND | EV-OPS-005-POS<br>EV-OPS-005-NEG<br>EV-OPS-005-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-REL-001 | J19 | C-026, C-030, C-031 | TC-REL-001-POS<br>TC-REL-001-NEG<br>TC-REL-001-BND | EV-REL-001-POS<br>EV-REL-001-NEG<br>EV-REL-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-REL-002 | J19 | C-026, C-030, C-031 | TC-REL-002-POS<br>TC-REL-002-NEG<br>TC-REL-002-BND | EV-REL-002-POS<br>EV-REL-002-NEG<br>EV-REL-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| FR-REL-003 | J19 | C-026, C-030, C-031 | TC-REL-003-POS<br>TC-REL-003-NEG<br>TC-REL-003-BND | EV-REL-003-POS<br>EV-REL-003-NEG<br>EV-REL-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-SEC-001 | Security | C-003, C-012, C-023, C-026, C-028 | TC-SEC-001-POS<br>TC-SEC-001-NEG<br>TC-SEC-001-BND | EV-SEC-001-POS<br>EV-SEC-001-NEG<br>EV-SEC-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-SEC-002 | Security | C-003, C-012, C-023, C-026, C-028 | TC-SEC-002-POS<br>TC-SEC-002-NEG<br>TC-SEC-002-BND | EV-SEC-002-POS<br>EV-SEC-002-NEG<br>EV-SEC-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-SEC-003 | Security | C-003, C-012, C-023, C-026, C-028 | TC-SEC-003-POS<br>TC-SEC-003-NEG<br>TC-SEC-003-BND | EV-SEC-003-POS<br>EV-SEC-003-NEG<br>EV-SEC-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-SEC-004 | Security | C-003, C-012, C-023, C-026, C-028 | TC-SEC-004-POS<br>TC-SEC-004-NEG<br>TC-SEC-004-BND | EV-SEC-004-POS<br>EV-SEC-004-NEG<br>EV-SEC-004-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-PRV-001 | Privacy | C-021, C-023, C-027, C-035 | TC-PRV-001-POS<br>TC-PRV-001-NEG<br>TC-PRV-001-BND | EV-PRV-001-POS<br>EV-PRV-001-NEG<br>EV-PRV-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-PRV-002 | Privacy | C-021, C-023, C-027, C-035 | TC-PRV-002-POS<br>TC-PRV-002-NEG<br>TC-PRV-002-BND | EV-PRV-002-POS<br>EV-PRV-002-NEG<br>EV-PRV-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-REL-001 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | TC-REL-001-POS<br>TC-REL-001-NEG<br>TC-REL-001-BND | EV-REL-001-POS<br>EV-REL-001-NEG<br>EV-REL-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-REL-002 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | TC-REL-002-POS<br>TC-REL-002-NEG<br>TC-REL-002-BND | EV-REL-002-POS<br>EV-REL-002-NEG<br>EV-REL-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-REL-003 | Reliability | C-006, C-008, C-009, C-010, C-024, C-025, C-027, C-033, C-034 | TC-REL-003-POS<br>TC-REL-003-NEG<br>TC-REL-003-BND | EV-REL-003-POS<br>EV-REL-003-NEG<br>EV-REL-003-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-COST-001 | Cost | C-016, C-034 | TC-COST-001-POS<br>TC-COST-001-NEG<br>TC-COST-001-BND | EV-COST-001-POS<br>EV-COST-001-NEG<br>EV-COST-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-COST-002 | Cost | C-016, C-034 | TC-COST-002-POS<br>TC-COST-002-NEG<br>TC-COST-002-BND | EV-COST-002-POS<br>EV-COST-002-NEG<br>EV-COST-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-COMP-001 | Compatibility | C-001, C-002, C-004, C-005, C-009, C-011, C-013, C-014, C-017, C-019 | TC-COMP-001-POS<br>TC-COMP-001-NEG<br>TC-COMP-001-BND | EV-COMP-001-POS<br>EV-COMP-001-NEG<br>EV-COMP-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-COMP-002 | Compatibility | C-001, C-002, C-004, C-005, C-009, C-011, C-013, C-014, C-017, C-019 | TC-COMP-002-POS<br>TC-COMP-002-NEG<br>TC-COMP-002-BND | EV-COMP-002-POS<br>EV-COMP-002-NEG<br>EV-COMP-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-PERF-001 | Performance | C-008, C-015, C-016, C-029, C-034 | TC-PERF-001-POS<br>TC-PERF-001-NEG<br>TC-PERF-001-BND | EV-PERF-001-POS<br>EV-PERF-001-NEG<br>EV-PERF-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-PERF-002 | Performance | C-008, C-015, C-016, C-029, C-034 | TC-PERF-002-POS<br>TC-PERF-002-NEG<br>TC-PERF-002-BND | EV-PERF-002-POS<br>EV-PERF-002-NEG<br>EV-PERF-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-UX-001 | Usability | C-001, C-004, C-005, C-009, C-010, C-011, C-012, C-013, C-014, C-032, C-033 | TC-UX-001-POS<br>TC-UX-001-NEG<br>TC-UX-001-BND | EV-UX-001-POS<br>EV-UX-001-NEG<br>EV-UX-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-UX-002 | Usability | C-001, C-004, C-005, C-009, C-010, C-011, C-012, C-013, C-014, C-032, C-033 | TC-UX-002-POS<br>TC-UX-002-NEG<br>TC-UX-002-BND | EV-UX-002-POS<br>EV-UX-002-NEG<br>EV-UX-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-MNT-001 | Maintainability | C-015, C-016, C-025, C-028, C-030, C-033 | TC-MNT-001-POS<br>TC-MNT-001-NEG<br>TC-MNT-001-BND | EV-MNT-001-POS<br>EV-MNT-001-NEG<br>EV-MNT-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-MNT-002 | Maintainability | C-015, C-016, C-025, C-028, C-030, C-033 | TC-MNT-002-POS<br>TC-MNT-002-NEG<br>TC-MNT-002-BND | EV-MNT-002-POS<br>EV-MNT-002-NEG<br>EV-MNT-002-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-EVD-001 | Verifiability | C-026, C-030 | TC-EVD-001-POS<br>TC-EVD-001-NEG<br>TC-EVD-001-BND | EV-EVD-001-POS<br>EV-EVD-001-NEG<br>EV-EVD-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |
| NFR-DR-001 | Recoverability | C-025, C-027, C-035 | TC-DR-001-POS<br>TC-DR-001-NEG<br>TC-DR-001-BND | EV-DR-001-POS<br>EV-DR-001-NEG<br>EV-DR-001-BND | Candidate contract mapping; test/evidence IDs assigned as design-only slots |

## 3. Coverage checks

- Source requirements expected: 90 unique IDs (69 FR + 21 NFR).
- Candidate mapping rows generated: 90.
- Every source ID has at least one candidate C-ID by requirement family.
- Stable test-case design IDs have been assigned in the P10/P12 test catalog; none has been implemented or executed.
- Evidence artifact IDs are reserved in the P10/P12 catalog; no evidence artifact has been generated.
- Candidate contract mappings still require manual semantic review and exact contract ownership/version assignment. Test/evidence IDs are stable design identifiers only.
- Requirements that depend on the exact pinned OpenCode build remain conditional on P2 owner-side version capture.

## 4. Required next refinement

For every row:
- Verify each candidate C-ID against the requirement's full acceptance statement.
- Remove irrelevant contract associations and add missing ones.
- Record contract owner/source/version and exact status.
- Identify cross-contract transaction, authorization and data lifecycle boundaries.
- Refine the assigned test-case IDs into detailed steps, fixtures, assertions and test-layer classifications.
- Generate the reserved evidence artifacts only after tests execute; map them to P10 quality gates and P11 release gates.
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
