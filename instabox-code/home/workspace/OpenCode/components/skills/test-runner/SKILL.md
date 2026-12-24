---
name: test-runner
description: |
  Execute end-to-end tests for skills and verify they're working correctly.
  Use when you need to validate that skills are properly installed and 
  can be invoked by agents.
---

## Overview
Functional test runner that validates skill discovery and execution.

## Usage
@test-runner --all     # Test all installed skills
@test-runner <skill-id>  # Test specific skill

## Test procedure
1. Verify SKILL.md exists at expected path
2. Check frontmatter has required fields
3. Validate skill ID matches path
4. Simulate execution scenario

## Example output
✓ file-inspector: PASS
✓ superpowers: PASS
✓ skills-sh-registry: PASS