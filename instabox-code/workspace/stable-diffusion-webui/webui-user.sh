#!/usr/bin/env bash
# Use system Python 3.13 which has all modules
export python_cmd="/usr/bin/python3"
# Disable venv, use system Python directly
export venv_dir="-"
# Command line arguments - CPU mode
export COMMANDLINE_ARGS="--listen --port 7860 --skip-prepare-environment --skip-python-version-check --skip-torch-cuda-test --use-cpu all"
