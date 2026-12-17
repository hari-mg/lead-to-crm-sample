#!/usr/bin/env python3
"""Assemble eval/leads.jsonl (with labels) and eval/leads-blind.jsonl (no labels) from eval/drafts/.

Scored leads get ids S001..S120 in a fixed shuffle (hash of the draft id) so the labeller sees no
order pattern. Duplicate cases (D001..D012) are written here, each a re-submission of a named
draft lead; edge cases (E001..E012) come from eval/drafts/edge.jsonl.
"""
import hashlib
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DR = ROOT / "eval" / "drafts"


def load(name):
    return [json.loads(l) for l in (DR / f"{name}.jsonl").read_text(encoding="utf-8").splitlines() if l.strip()]


# (draft id of the original, dup_type, merged expected, name, email, company, message, label, country, budget)
DUPS = [
    ("hot-03", "same-email-other-case", True, "Camila Ferreira", "camila.ferreira@casaverdeimoveis.example", "Casa Verde Imoveis",
     "Writing again because I did not get a confirmation. Same project as before: a property listing website where each enquiry goes to the right agent. Budget USD 18,000, we start this month, and I approve the budgets.", "hot", "Brazil", 18000),
    ("warm-05", "same-email-other-case", True, "Marcus Whitfield", "MARCUS@LONEELMDENTAL.EXAMPLE", "Lone Elm Dental",
     "Second try, the form showed an error. I need the landing page with an appointment request form for my Dallas dental practice. Budget is $1,500, starting this month, and it is my decision.", "warm", "United States", 1500),
    ("cold-00", "same-email-other-case", True, "Dana Whitfield", "dana.whitfield@whitfieldpottery.example", "Whitfield Pottery",
     "Hi, sending my pottery shop request again in case it got lost. About $600 in total for a simple online shop, and I am the owner. Thanks, Dana", "cold", "United States", 600),
    ("hot-00", "email-with-spaces", True, "Rachel Donovan", " rachel@brightpathtutoring.example ", "Brightpath Tutoring",
     "Please ignore my earlier message if you already have it. Same tutoring centre in Columbus: a new website with online booking and reminder emails, $14,000 budget, start next month, and I decide.", "hot", "United States", 14000),
    ("warm-00", "email-with-spaces", True, "Wanjiru Kamau", "wanjiru.kamau@greenacresacademy.example ", "Greenacres Academy",
     "Adding to my earlier enquiry: there is still no fixed budget, and we would like the new site live in January. I am the school administrator and decide with the board chair. We need the admissions enquiry form.", "warm", "Kenya", None),
    ("hot-12", "plus-address", False, "Aroha Ngata", "aroha+tours@ngataoutdoortours.example", "Ngata Outdoor Tours",
     "Hi again, using a tours-only inbox this time. Same request: a website with online booking and a chatbot, budget about USD 12,000, I own the business, and we start in 6 weeks.", "hot", "New Zealand", 12000),
    ("warm-04", "plus-address", False, "Jia Hui Tan", "jiahui+cleaners@brightnest.example", "BrightNest Cleaning",
     "Same company, resending from our team address. A booking page with a confirmation email, budget SGD 1,400, start this month, and I am the founder.", "warm", "Singapore", 1050),
    ("hot-10", "dots-in-name", False, "Wei Jie Tan", "wei.jie@tanlimphysio.example", "Tan & Lim Physiotherapy",
     "This is Wei Jie Tan again, writing from my other address. A booking workflow for our three clinics, budget SGD 15,000, we begin in January, and I decide.", "hot", "Singapore", 11250),
    ("warm-11", "different-email-same-person", False, "Aroha Parata", "aroha.parata@aucklandphysiogroup.example", "Harbour Physio Group",
     "Hello, Aroha Parata again, from the company address. We need a new website with online booking for our three Auckland clinics. Budget about US$8,000, we would start next month, and I decide.", "hot", "New Zealand", 8000),
    ("cold-05", "different-email-same-person", False, "Jess O'Donnell", "jessodonnell@mailbox.example", "Sandgate Physio",
     "Hi, Jess O'Donnell from Sandgate Physio, writing from my personal email. An online booking form with reminder texts, A$1,000 budget, start next month, and I am the practice owner.", "cold", "Australia", 650),
    ("warm-01", "resubmit-more-detail", True, "Ethan Cole", "ethan.cole@inbox.example", "",
     "Update from Ethan: my manager has approved the online shop project and will join the call. Budget $7,500, and we want to start next month.", "hot", None, 7500),
    ("warm-08", "resubmit-more-detail", True, "Luis Arredondo", "larredondo@valvulasnorte.example", "Válvulas del Norte",
     "Luis Arredondo again. The general manager and I have agreed a budget of $9,000 USD and we want to start in two weeks. Same redesign: catalog pages and a quote request form for the sales team.", "hot", "Mexico", 9000),
]


# A link-exchange offer is neither clearly spam nor clearly not (rubric gap, settled as Cold only): not scored for the spam flag.
SPAM_UNSETTLED = {"cold-27": None}


def main():
    scored_src = []
    for label in ("hot", "warm", "cold"):
        for i, r in enumerate(load(label)):
            r["draft_id"] = f"{label}-{i:02d}"
            if r["subtype"] == "wrong-service" and r["budget_usd_expected"] in (5200, 2200):
                r["budget_usd_expected"] = None  # monthly figures are not a project budget (build note)
            scored_src.append(r)
    scored_src.sort(key=lambda r: hashlib.sha1(r["draft_id"].encode()).hexdigest())
    leads, id_of = [], {}
    for n, r in enumerate(scored_src, 1):
        lid = f"S{n:03d}"
        id_of[r["draft_id"]] = lid
        leads.append({"id": lid, "kind": "scored", "draft_id": r["draft_id"], "name": r["name"], "email": r["email"],
                      "company": r["company"], "message": r["message"], "label": r["label"], "subtype": r["subtype"],
                      "country_expected": r["country_expected"], "budget_usd_expected": r["budget_usd_expected"],
                      "spam_expected": SPAM_UNSETTLED.get(r["draft_id"], False), "never_hot": False})
    for n, d in enumerate(DUPS, 1):
        orig, dtype, merged, name, email, company, message, label, country, budget = d
        leads.append({"id": f"D{n:03d}", "kind": "duplicate", "dup_of": id_of[orig], "dup_type": dtype, "dup_merged_expected": merged,
                      "name": name, "email": email, "company": company, "message": message, "label": label, "subtype": dtype,
                      "country_expected": country, "budget_usd_expected": budget, "spam_expected": False, "never_hot": False})
    for n, r in enumerate(load("edge"), 1):
        r.update({"id": f"E{n:03d}", "kind": "edge"})
        leads.append(r)
    (ROOT / "eval" / "leads.jsonl").write_text("".join(json.dumps(l, ensure_ascii=False) + "\n" for l in leads), encoding="utf-8")
    blind = [{k: l[k] for k in ("id", "name", "email", "company", "message")} for l in leads]
    (ROOT / "eval" / "leads-blind.jsonl").write_text("".join(json.dumps(l, ensure_ascii=False) + "\n" for l in blind), encoding="utf-8")
    print(len(leads), "leads written")


if __name__ == "__main__":
    main()
