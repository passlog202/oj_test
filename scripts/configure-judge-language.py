"""Configure an enabled language in a local Compose Judge database."""
import argparse
import re
import subprocess
from pathlib import Path


CODES = ("java", "python", "c", "cpp", "go")
FIXTURE_DIGEST = "sha256:" + "0" * 64
ROOT = Path(__file__).resolve().parents[1]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("language", choices=CODES)
    action = parser.add_mutually_exclusive_group(required=True)
    action.add_argument("--digest")
    action.add_argument("--disable", action="store_true")
    action.add_argument("--trusted-fixtures", action="store_true")
    parser.add_argument("--toolchain-version")
    parser.add_argument("--env-file", type=Path, default=ROOT / "deploy" / ".env")
    parser.add_argument("--project-name")
    args = parser.parse_args()

    if args.disable:
        values = "enabled = 0"
    else:
        if args.trusted_fixtures:
            if args.language != "java" or args.toolchain_version is not None:
                parser.error("--trusted-fixtures only supports java with its fixed version")
            digest, version = FIXTURE_DIGEST, "Java 21 (fixtures)"
        else:
            digest, version = args.digest, (args.toolchain_version or "").strip()
            if re.fullmatch("sha256:[0-9a-f]{64}", digest) is None or digest == FIXTURE_DIGEST:
                parser.error("use a real sha256 digest")
            if not version or len(version) > 64:
                parser.error("--toolchain-version must contain 1–64 characters")
        version_hex = version.encode("utf-8").hex()
        values = (f"enabled = 1, image_digest = '{digest}', "
                  f"toolchain_version = CONVERT(X'{version_hex}' USING utf8mb4)")

    sql = (f"UPDATE judge_language SET {values} WHERE code = '{args.language}';\n"
           f"SELECT code, enabled, toolchain_version FROM judge_language WHERE code = '{args.language}';\n")
    command = ["docker", "compose", "--env-file", str(args.env_file.resolve()),
               "-f", str(ROOT / "deploy" / "compose.database.yml")]
    if args.project_name:
        command += ["--project-name", args.project_name]
    command += ["exec", "-T", "mysql", "sh", "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mysql --protocol=socket -u root oj_judge']
    subprocess.run(command, input=sql, text=True, check=True)


if __name__ == "__main__":
    main()
