"""Import local declared synthetic speech without loading server or credentials."""
import argparse
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('cohort_import', ROOT / 'modules/02_voice/cohort_import.py')
cohort_import = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cohort_import)


def main():
    parser = argparse.ArgumentParser(description='导入 26 音色固定合成资源包；不生成、不聚类、不激活')
    parser.add_argument('manifest', type=Path, help='本地资源包 manifest.json')
    parser.add_argument('--check', action='store_true', help='仅预检，不写入')
    parser.add_argument('--id', dest='cohort_id', help='可选新资源 ID；已存在时拒绝覆盖')
    args = parser.parse_args()
    result = cohort_import.import_cohort(args.manifest, ROOT, dry_run=args.check, cohort_id=args.cohort_id)
    print(json.dumps(result, ensure_ascii=False, indent=2))
    return 0 if result['status'] == 'ok' else 1


if __name__ == '__main__':
    raise SystemExit(main())
