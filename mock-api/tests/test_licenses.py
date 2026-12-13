from __future__ import annotations

import importlib.util
from pathlib import Path


def _load_checker():
    script = Path(__file__).resolve().parents[2] / "scripts" / "check_licenses.py"
    spec = importlib.util.spec_from_file_location("check_licenses", script)
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


def test_spdx_evaluator_and_or_precedence_and_forbidden_licenses() -> None:
    mod = _load_checker()
    assert mod.evaluate_spdx("MIT") is True
    assert mod.evaluate_spdx("Apache-2.0") is True
    assert mod.evaluate_spdx("BSD-3-Clause") is True
    assert mod.evaluate_spdx("MIT OR GPL-3.0") is True
    assert mod.evaluate_spdx("(Apache-2.0 OR BSD-2-Clause) AND MIT") is True
    # Forbidden or compound AND with non-allowed license MUST fail
    assert mod.evaluate_spdx("GPL-3.0") is False
    assert mod.evaluate_spdx("AGPL-3.0") is False
    assert mod.evaluate_spdx("MPL-2.0") is False
    assert mod.evaluate_spdx("MIT AND MPL-2.0") is False
    assert mod.evaluate_spdx("Apache-2.0 AND GPL-2.0") is False
    assert mod.evaluate_spdx("UNKNOWN") is False
    assert mod.evaluate_spdx("") is False
