"""Integration & boundary tests for IOI isolate lightweight sandbox runner."""
import json
import os
import queue
import tempfile
import unittest
from pathlib import Path

from isolate_runner import IsolateRunner

ISOLATE_BIN = Path("/usr/local/bin/isolate")
IMAGES_FILE = Path(__file__).resolve().parent.parent / ".local" / "isolate-images.json"
DEFAULT_JAVA_HOME = os.environ.get("JAVA_HOME", "/home/azureuser/.local/opt/jdk-21.0.13.1+2")


def _payload(language, code, inputs, time_limit_ms=2000, memory_limit_kib=131072, images=None):
    return {
        "submitId": "9001",
        "generation": 1,
        "language": language,
        "imageDigest": (images or {}).get(language, f"sha256:{'a' * 64}"),
        "code": code,
        "timeLimitMs": time_limit_ms,
        "memoryLimitKiB": memory_limit_kib,
        "inputs": inputs,
    }


@unittest.skipUnless(
    ISOLATE_BIN.is_file() and os.geteuid() == 0,
    "requires root privileges and /usr/local/bin/isolate",
)
class IsolateRunnerBoundaryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.images = (
            json.loads(IMAGES_FILE.read_text(encoding="utf-8"))
            if IMAGES_FILE.is_file()
            else {lang: f"sha256:{'a' * 64}" for lang in ("c", "cpp", "go", "java", "python")}
        )
        cls.tmpdir = tempfile.TemporaryDirectory(prefix="oj-isolate-test-")
        cls.runner = IsolateRunner(
            cls.images,
            worker="test-isolate",
            work=cls.tmpdir.name,
            slots=2,
            java_home=DEFAULT_JAVA_HOME,
        )
        # Use isolated box IDs (50..53) so tests never collide with a live sandbox daemon.
        cls.runner._boxes = queue.Queue()
        for box_id in range(50, 54):
            cls.runner._boxes.put(box_id)
        cls.runner.verify_measurement()

    @classmethod
    def tearDownClass(cls):
        for box_id in range(50, 54):
            cls.runner._run_isolate(["--cg", f"--box-id={box_id}", "--cleanup"], timeout=5)
        cls.tmpdir.cleanup()

    def test_all_five_languages_execute_and_measure_memory(self):
        samples = {
            "python": "a, b = map(int, input().split())\nprint(a + b)\n",
            "c": '#include <stdio.h>\nint main(){int a,b;if(scanf("%d%d",&a,&b)==2)printf("%d\\n",a+b);return 0;}\n',
            "cpp": '#include <iostream>\nint main(){int a,b;if(std::cin>>a>>b)std::cout<<(a+b)<<"\\n";return 0;}\n',
            "go": 'package main\nimport "fmt"\nfunc main(){var a,b int;fmt.Scan(&a,&b);fmt.Println(a+b)}\n',
            "java": (
                "import java.util.Scanner;\n"
                "public class Main{public static void main(String[] a){"
                "Scanner s=new Scanner(System.in);System.out.println(s.nextInt()+s.nextInt());}}\n"
            ),
        }
        for lang, code in samples.items():
            with self.subTest(language=lang):
                res = self.runner.execute(
                    _payload(lang, code, ["17 25\n"], images=self.images)
                )
                self.assertEqual(res["outcome"], "COMPLETED", res)
                case = res["cases"][0]
                self.assertEqual(case["terminationReason"], "EXITED", case)
                self.assertEqual(case["exitCode"], 0, case)
                self.assertEqual(case["output"].strip(), "42")
                self.assertIsInstance(case["memoryKiB"], int)
                self.assertGreater(case["memoryKiB"], 0)

    def test_compile_rejected_for_cpp_and_go(self):
        bad_sources = {
            "cpp": "int main() { broken_syntax }\n",
            "go": "package main\nfunc main() { undefined_var() }\n",
        }
        for lang, code in bad_sources.items():
            with self.subTest(language=lang):
                res = self.runner.execute(
                    _payload(lang, code, [""], images=self.images)
                )
                self.assertEqual(res["outcome"], "COMPILE_REJECTED", res)
                self.assertEqual(res["reason"], "SOURCE_ERROR", res)

    def test_python_timeout_boundary(self):
        res = self.runner.execute(
            _payload(
                "python",
                "while True:\n    pass\n",
                [""],
                time_limit_ms=300,
                images=self.images,
            )
        )
        self.assertEqual(res["outcome"], "COMPLETED", res)
        self.assertEqual(res["cases"][0]["terminationReason"], "TIMEOUT", res["cases"][0])

    def test_python_oom_boundary(self):
        res = self.runner.execute(
            _payload(
                "python",
                "x = bytearray(96 * 1024 * 1024)\nprint(len(x))\n",
                [""],
                time_limit_ms=2000,
                memory_limit_kib=32768,
                images=self.images,
            )
        )
        self.assertEqual(res["outcome"], "COMPLETED", res)
        self.assertEqual(res["cases"][0]["terminationReason"], "OOM", res["cases"][0])

    def test_python_output_limit_boundary(self):
        res = self.runner.execute(
            _payload(
                "python",
                "print('A' * (128 * 1024))\n",
                [""],
                time_limit_ms=2000,
                images=self.images,
            )
        )
        self.assertEqual(res["outcome"], "COMPLETED", res)
        self.assertEqual(res["cases"][0]["terminationReason"], "OUTPUT_LIMIT", res["cases"][0])


class IsolateWorkDirSweepTest(unittest.TestCase):
    def test_sweep_work_dir_cleans_orphaned_meta_files_and_go_overlay_dirs(self):
        with tempfile.TemporaryDirectory(prefix="oj-sweep-test-") as td:
            work = Path(td)
            (work / "compile-meta-abc").write_text("x", encoding="utf-8")
            (work / "run-meta-def").write_text("y", encoding="utf-8")
            (work / "probe-meta-ghi").write_text("z", encoding="utf-8")
            ovl = work / "go-ovl-123"
            (ovl / "upper").mkdir(parents=True)
            keep = work / "keep.txt"
            keep.write_text("keep", encoding="utf-8")

            runner = IsolateRunner({}, worker="test", work=work, slots=1)
            runner._sweep_work_dir()

            self.assertEqual([p.name for p in work.iterdir()], ["keep.txt"])


if __name__ == "__main__":
    unittest.main()
