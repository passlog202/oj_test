"""Compare the canonical status schema with the documented and persisted domains."""
import json
import re
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SCHEMA = ROOT / "contracts/judge-status.schema.json"
ARCHITECTURE = ROOT / "在线判题系统（OJ）-架构设计框架.md"
DDL = ROOT / "oj-judge-service/src/main/resources/db/migration/V1__create_judge_tables.sql"
JAVA = ROOT / "oj-backend/src/main/java/com/oj/judge/Verdict.java"


def require(condition, message):
    if not condition:
        raise ValueError(message)


def main():
    schema = json.loads(SCHEMA.read_text(encoding="utf-8"))
    canonical = {}
    for variant in schema["oneOf"]:
        properties = variant["properties"]
        number = variant["x-db-status"]
        name = properties["status"]["const"]
        info = properties["judgeInfo"]
        reasons = tuple(info.get("properties", {}).get("reasonCode", {}).get("enum", []))
        require(number not in canonical, f"Duplicate DB status {number}")
        require(name not in (status for status, _ in canonical.values()), f"Duplicate status {name}")
        require(info["type"] == ("object" if reasons else "null"), f"Invalid judgeInfo for {name}")
        canonical[number] = (name, reasons)

    document = ARCHITECTURE.read_text(encoding="utf-8")
    section = document.split("### 7.4 ", 1)[1].split("## 八、", 1)[0]
    documented = {
        int(number): (name, () if reasons == "—" else tuple(reasons.split(" / ")))
        for number, name, reasons in re.findall(
            r"^\| (\d+) \| ([A-Z_]+) \| ([^|]+) \|", section, re.M
        )
    }
    require(documented == canonical, "Architecture §7.4 differs from the canonical schema")

    ddl = DDL.read_text(encoding="utf-8")
    state = re.search(r"ck_submit_state CHECK \(status BETWEEN (\d+) AND (\d+)\)", ddl)
    require(state, "Judge DDL is missing the expected status constraint")
    low, high = map(int, state.groups())
    require(set(canonical) == set(range(low, high + 1)), "Judge DDL status range differs from the schema")

    result = re.search(
        r"ck_submit_result CHECK \(\s*"
        r"\(status IN \(([^)]+)\) AND judge_info IS NULL\)\s*"
        r"OR \(status BETWEEN (\d+) AND (\d+) AND judge_info IS NOT NULL",
        ddl,
    )
    require(result, "Judge DDL is missing the expected result constraint")
    pending, first_terminal, last_terminal = result.groups()
    require({int(value) for value in pending.split(",")} ==
            {number for number, (_, reasons) in canonical.items() if not reasons},
            "Nonterminal DB statuses differ from the schema")
    require(set(range(int(first_terminal), int(last_terminal) + 1)) ==
            {number for number, (_, reasons) in canonical.items() if reasons},
            "Terminal DB statuses differ from the schema")
    implementation = JAVA.read_text(encoding="utf-8")
    enum_values = {int(number): name for name, number in re.findall(
        r"^\s+([A-Z_]+)\((\d+)\)[,;]$", implementation, re.M
    )}
    require(enum_values == {number: name for number, (name, _) in canonical.items()},
            "Java Verdict differs from the canonical schema")
    print(f"Checked {len(canonical)} statuses against SQL, documentation and Java")


if __name__ == "__main__":
    main()
