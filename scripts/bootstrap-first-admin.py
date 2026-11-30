"""Promote a registered account to the first administrator of a Compose OJ database."""
import argparse
import re
import subprocess
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ACCOUNT_PATTERN = r"[A-Za-z0-9][A-Za-z0-9_.-]{2,63}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("account", help="Account already created through the public registration API.")
    parser.add_argument("--env-file", type=Path, default=ROOT / "deploy" / ".env")
    parser.add_argument("--project-name", help="Compose project that owns the target MySQL service.")
    args = parser.parse_args()
    if re.fullmatch(ACCOUNT_PATTERN, args.account) is None:
        parser.error("account must contain 3–64 allowed ASCII characters and start with a letter or digit")
    account = args.account.lower()
    account_hex = account.encode("ascii").hex()

    # Hold a session lock until after commit so concurrent bootstrap calls cannot create two first admins.
    sql = f"""
SET @bootstrap_locked = GET_LOCK('oj_user:first_admin', 5);
START TRANSACTION;
SET @target_id = NULL, @target_role = NULL;
SELECT id, user_role INTO @target_id, @target_role
FROM `user`
WHERE user_account = X'{account_hex}' AND is_delete = 0 AND @bootstrap_locked = 1
FOR UPDATE;
SELECT COUNT(*) INTO @admin_count FROM `user` WHERE user_role = 'admin' AND is_delete = 0;
UPDATE `user` SET user_role = 'admin'
WHERE id = @target_id AND user_role = 'user' AND is_delete = 0
  AND @bootstrap_locked = 1 AND @admin_count = 0;
SET @promoted = ROW_COUNT();
COMMIT;
DO RELEASE_LOCK('oj_user:first_admin');
SELECT CASE
    WHEN COALESCE(@bootstrap_locked, 0) <> 1 THEN 'LOCK_UNAVAILABLE'
    WHEN @target_role = 'admin' THEN 'ALREADY_ADMIN'
    WHEN @admin_count > 0 THEN 'ADMIN_EXISTS'
    WHEN @target_id IS NULL THEN 'ACCOUNT_NOT_FOUND'
    WHEN @promoted = 1 THEN 'PROMOTED'
    ELSE 'NOT_PROMOTED'
END;
"""
    command = ["docker", "compose", "--env-file", str(args.env_file.resolve()),
               "-f", str(ROOT / "deploy" / "compose.database.yml")]
    if args.project_name:
        command += ["--project-name", args.project_name]
    command += ["exec", "-T", "mysql", "sh", "-c",
                'MYSQL_PWD="$MYSQL_ROOT_PASSWORD" exec mysql --protocol=socket -u root -BN oj_user']
    result = subprocess.run(command, input=sql, text=True, stdout=subprocess.PIPE, check=True).stdout.strip()
    if result == "PROMOTED":
        print(f"First administrator initialized: {account}. Sign in again to obtain an administrator session.")
    elif result == "ALREADY_ADMIN":
        print(f"Account {account} is already an administrator.")
    else:
        messages = {
            "LOCK_UNAVAILABLE": "Could not obtain the bootstrap lock. Retry after the other initialization finishes.",
            "ADMIN_EXISTS": "An active administrator already exists; no role was changed. Use the admin API.",
            "ACCOUNT_NOT_FOUND": "Account not found; register it first. No role was changed.",
            "NOT_PROMOTED": "No role was changed. Verify that the account is active and has the user role.",
        }
        raise SystemExit(messages.get(result, "Unexpected MySQL response; verify the database before retrying."))


if __name__ == "__main__":
    main()
