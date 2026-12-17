"""The n8n pack's owner rule (pack/tools/code/lib_region.js) must give the same owner as the live demo's (twin/src/core/owner.ts),
because the demo is the source (SPEC 6.3). The three country lists are read out of both source files and compared, so a list edited
in one place fails here until the other follows. The twin is not changed by the pack."""
import json
import re
import shutil
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TWIN = (ROOT / "twin" / "src" / "core" / "owner.ts").read_text(encoding="utf-8")
PACK = (ROOT / "pack" / "tools" / "code" / "lib_region.js").read_text(encoding="utf-8")
NAMES = ("AMERICAS", "EUROPE_AFRICA", "ASIA_PACIFIC")


def lists_of(source):
    """{list name: [normalised countries]} from `const NAME = list("a|b" + "c|d");`, in either file."""
    out = {}
    for name in NAMES:
        m = re.search(r"const " + name + r" = list\((.*?)\);", source, re.S)
        if not m:
            raise AssertionError(f"{name} not found as const {name} = list(...)")
        text = re.sub(r"//[^\n]*", "", m.group(1))
        strings = [a or b for a, b in re.findall(r'"((?:[^"\\]|\\.)*)"|\'((?:[^\'\\]|\\.)*)\'', text)]
        out[name] = [x.strip().lower() for x in "".join(strings).split("|")]
    return out


class OwnerParity(unittest.TestCase):
    def test_the_three_lists_are_identical(self):
        twin, pack = lists_of(TWIN), lists_of(PACK)
        for name in NAMES:
            with self.subTest(name):
                self.assertGreater(len(twin[name]), 20, "the extraction found too few countries; the parser needs a look")
                self.assertEqual(pack[name], twin[name], f"{name} differs: only in the twin {sorted(set(twin[name]) - set(pack[name]))}, only in the pack {sorted(set(pack[name]) - set(twin[name]))}")

    def test_the_same_name_in_two_lists_resolves_the_same_way(self):
        # the twin lets a later list win (Asia-Pacific over Europe over Americas); the pack builds its map in the same order
        self.assertRegex(PACK, r"for \(const c of AMERICAS\)[^\n]*\nfor \(const c of EUROPE_AFRICA\)[^\n]*\nfor \(const c of ASIA_PACIFIC\)")
        self.assertRegex(TWIN, r'for \(const c of AMERICAS\)[^\n]*\nfor \(const c of EUROPE_AFRICA\)[^\n]*\nfor \(const c of ASIA_PACIFIC\)')

    def test_the_normalisation_is_the_same(self):
        self.assertIn(".trim().toLowerCase().replace(/\\s+/g, \" \")", TWIN)
        self.assertIn(".trim().toLowerCase().replace(/\\s+/g, ' ')", PACK)

    @unittest.skipUnless(shutil.which("node"), "node is not installed")
    def test_every_listed_country_and_some_odd_spellings_give_the_same_owner(self):
        """Run the pack's ownerFor on every country of the twin's lists (padded, in capitals) and compare with the list the twin put it in."""
        twin = lists_of(TWIN)
        want = {}
        for name, owner in (("AMERICAS", "Maya"), ("EUROPE_AFRICA", "Tom"), ("ASIA_PACIFIC", "Priya")):
            for c in twin[name]:
                want[c] = owner  # a later list wins, as in the twin
        js = PACK + "\nconst s = { ownerAmericas: 'Maya', ownerEuropeAfrica: 'Tom', ownerAsiaPacific: 'Priya', ownerDefault: 'Maya' };\n" \
            "const want = " + json.dumps(want) + ";\nconst bad = [];\n" \
            "for (const [c, o] of Object.entries(want)) { for (const v of [c, '  ' + c.toUpperCase() + ' ', c.replace(/ /g, '   ')]) if (ownerFor(v, s) !== o) bad.push(v); }\n" \
            "for (const v of [null, undefined, '', 'Narnia', 'Atlantis']) if (ownerFor(v, s) !== 'Maya') bad.push(String(v));\n" \
            "console.log(JSON.stringify(bad));"
        r = subprocess.run(["node", "-e", js], capture_output=True, text=True, timeout=60)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(json.loads(r.stdout), [])


if __name__ == "__main__":
    unittest.main()
