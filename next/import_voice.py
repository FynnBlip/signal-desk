"""Validate or import a declared synthetic cohort into the isolated workspace."""
import argparse
import importlib.util
import json
from pathlib import Path

NEXT = Path(__file__).resolve().parent
RUNTIME = NEXT / ".runtime" / "local"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("manifest", type=Path)
    parser.add_argument("--check", action="store_true", help="校验资源，不写入任何文件")
    parser.add_argument("--id", dest="cohort_id", help="为导入资源指定新 ID")
    args = parser.parse_args()
    spec = importlib.util.spec_from_file_location(
        "cohort_import", NEXT.parent / "modules" / "02_voice" / "cohort_import.py"
    )
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    result = module.import_cohort(args.manifest, RUNTIME, dry_run=args.check, cohort_id=args.cohort_id)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result["status"] == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
