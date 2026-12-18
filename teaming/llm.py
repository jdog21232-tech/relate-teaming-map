"""Optional LLM layer for `teaming ask --llm`. Off by default; nothing else in the project needs it.

The model never answers the question itself. It only turns the question into either
  (a) one of the existing question shapes (teaming/ask.py INTENTS) plus the names it mentions, or
  (b) one read-only Cypher query, used only when no shape fits.
The graph then answers, and the answer still prints the contract path that proves it.

Providers (environment variables, or a .env file in the working folder; see .env.example):
  TEAMING_LLM           ollama (default when --llm is given) | openai   (openai = any OpenAI-compatible endpoint)
  TEAMING_LLM_MODEL     default qwen2.5:7b for ollama; required for openai
  TEAMING_LLM_BASE_URL  default http://localhost:11434 for ollama; required for openai
  TEAMING_LLM_API_KEY   openai only; never needed for ollama
Standard library only (urllib). No SDK, no key required for the default.
"""
import json
import os
import re
import time
import urllib.request
from pathlib import Path

from teaming.ask import FIVE, INTENTS, STATE_NAMES, norm_name

DEFAULT_OLLAMA_MODEL = "qwen2.5:7b"

# Cypher clauses and procedures that write or reach outside the store. Checked after string literals and
# comments are removed. The store is also opened read-only, so this is the second of two locks.
WRITE_WORDS = r"\b(CREATE|MERGE|DELETE|DETACH|SET|REMOVE|DROP|ALTER|RENAME|GRANT|DENY|REVOKE|LOAD\s+CSV|FOREACH|" \
              r"IN\s+TRANSACTIONS|USE|CALL\s+(db|dbms|apoc|gds)\.|START\s+DATABASE|STOP\s+DATABASE)\b"


class WriteRefused(ValueError):
    pass


def read_only_guard(cypher):
    """Raise WriteRefused unless `cypher` is one read-only statement. Returns the statement."""
    if not cypher or not cypher.strip():
        raise WriteRefused("empty query")
    text = re.sub(r"'(?:[^'\\]|\\.)*'|\"(?:[^\"\\]|\\.)*\"", "''", cypher)  # string literals
    text = re.sub(r"//[^\n]*|/\*.*?\*/", " ", text, flags=re.S)            # comments
    if ";" in text.strip().rstrip(";"):
        raise WriteRefused("only one statement is allowed")
    m = re.search(WRITE_WORDS, text, re.I)
    if m:
        raise WriteRefused(f"refused: '{m.group(0)}' would write or reach outside the read-only graph")
    if not re.match(r"\s*(MATCH|OPTIONAL\s+MATCH|WITH|UNWIND|RETURN|CALL\s*\{)", text, re.I):
        raise WriteRefused("a query must start with MATCH, OPTIONAL MATCH, WITH, UNWIND, RETURN or CALL {")
    return cypher.strip().rstrip(";")


def load_env(path=".env"):
    """Read KEY=VALUE lines from .env (if present) without overriding the real environment."""
    p = Path(path)
    if p.exists():
        for line in p.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


class LLM:
    def __init__(self, provider=None, model=None, base_url=None, api_key=None, timeout=120):
        load_env()
        self.provider = (provider or os.environ.get("TEAMING_LLM") or "ollama").lower()
        if self.provider not in ("ollama", "openai"):
            raise SystemExit(f"TEAMING_LLM={self.provider}: use ollama or openai")
        self.model = model or os.environ.get("TEAMING_LLM_MODEL") or (DEFAULT_OLLAMA_MODEL if self.provider == "ollama" else None)
        self.base = (base_url or os.environ.get("TEAMING_LLM_BASE_URL")
                     or ("http://localhost:11434" if self.provider == "ollama" else "")).rstrip("/")
        self.key = api_key or os.environ.get("TEAMING_LLM_API_KEY")
        self.timeout = timeout
        if self.provider == "openai" and not (self.model and self.base):
            raise SystemExit("TEAMING_LLM=openai needs TEAMING_LLM_MODEL and TEAMING_LLM_BASE_URL (see .env.example)")

    def chat_json(self, system, user):
        msgs = [{"role": "system", "content": system}, {"role": "user", "content": user}]
        if self.provider == "ollama":
            url, body, headers = f"{self.base}/api/chat", {"model": self.model, "messages": msgs, "stream": False,
                                                           "format": "json", "options": {"temperature": 0}}, {}
        else:
            url = f"{self.base}/chat/completions"
            body = {"model": self.model, "messages": msgs, "temperature": 0, "response_format": {"type": "json_object"}}
            headers = {"Authorization": f"Bearer {self.key}"} if self.key else {}
        req = urllib.request.Request(url, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", **headers})
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                d = json.load(r)
        except OSError as e:
            hint = " Is Ollama running (`ollama serve`) and the model pulled (`ollama pull %s`)?" % self.model \
                if self.provider == "ollama" else ""
            raise SystemExit(f"LLM call to {url} failed: {e}.{hint}")
        text = d["message"]["content"] if self.provider == "ollama" else d["choices"][0]["message"]["content"]
        return json.loads(text)


SCHEMA = """Graph (Relate, openCypher). Labels and key properties:
Agency{code,name} <-PART_OF- SubAgency{code,name} <-PART_OF- Office{code,name} <-AWARDED_BY- Award{key,piid,description,obligated,stub,fy,end_date}
Award -AWARDED_TO-> Recipient{key,uei,name,state,small_business,woman_owned,veteran_owned}
Award -HAS_SUBAWARD-> Subaward{key,number,amount,fy,description} -SUBAWARDED_TO-> Recipient
Award -CLASSIFIED_AS-> NAICS{code} | PSC{code};  Award -SET_ASIDE_FOR-> SetAside{code,name}
Award|Subaward -PERFORMED_IN-> Place{key,level,state};  county Place -PART_OF-> state Place (key 'SD','MN','IA','NE','ND',...)
Recipient -LOCATED_IN-> Place"""


def system_prompt():
    shapes = "\n".join(f"- {k}: {title} ({kind})" for k, (kind, title, _) in INTENTS.items())
    return f"""You route questions about US federal contracting to a graph query. Never answer the question yourself.
Reply with ONE JSON object and nothing else.

Pick the question shape that fits best:
{shapes}

Reply format when a shape fits:
{{"shape": "<one shape name above>",
 "states_performed": ["two-letter codes of states where the work was performed"],
 "states_based": ["two-letter codes of states where a firm is based / headquartered"],
 "naics": ["6-digit NAICS codes named in the question"],
 "buyer": "agency or sub-agency named, e.g. 'Department of the Air Force', or ''",
 "firm": "company named, or ''",
 "set_aside": "set-aside code or name (e.g. HZC, HUBZone, 8(a)), or ''",
 "term": "for what_i_sell_* shapes: the product or service words, or ''"}}
"the five states" means SD, MN, IA, NE, ND performed. A firm named as the subject of "subcontracts under X" or
"subcontractors of X" is the prime X; in "<firm> is/works as a subcontractor" the firm is the sub.

Only if no shape fits, reply {{"cypher": "<one read-only Cypher query>"}} that RETURNs a column `answer` and a column
`path` (a list of names along the contract path, e.g. [x IN nodes(p) | coalesce(x.name, x.piid, x.number)]).
Never write data.
{SCHEMA}"""


def _states(xs):
    out = []
    for x in xs or []:
        x = str(x).strip()
        code = STATE_NAMES.get(x.lower(), x.upper())
        if re.fullmatch(r"[A-Z]{2}", code) and code not in out:
            out.append(code)
    return out


def _org(vocab, name):
    low = (name or "").lower().strip()
    if not low:
        return None
    best = None
    for alias, label, code, full in vocab.orgs:
        if alias == low or alias in low or (len(low) >= 4 and low in alias):
            key = (alias == low, len(alias), label == "SubAgency")
            if best is None or key > best[0]:
                best = (key, label, code, full)
    return {"label": best[1], "code": best[2], "name": best[3]} if best else None


def _firm(vocab, name):
    n = norm_name(name or "")
    if not n:
        return None
    if n in vocab.firms:
        return {"name": n, "keys": vocab.firms[n]}
    starts = [k for k in vocab.firms if k.startswith(n + " ") or k == n]
    if starts:
        k = min(starts, key=len)
        return {"name": k, "keys": vocab.firms[k]}
    return None


def merge(e, plan, vocab):
    """Entities found by the rules (graph-grounded) win; the model's fill only what the rules missed.
    Every name the model gives is resolved against the graph's own names, or dropped."""
    e = dict(e)
    if not e["pop"]:
        e["pop"] = _states(plan.get("states_performed"))
    if not e["home"]:
        e["home"] = _states(plan.get("states_based"))
    if not e["naics"]:
        e["naics"] = [c for c in (plan.get("naics") or []) if re.fullmatch(r"\d{6}", str(c))]
    if not e["org"]:
        e["org"] = _org(vocab, plan.get("buyer"))
    if not e["firm"]:
        e["firm"] = _firm(vocab, plan.get("firm"))
    if not e["set_aside"] and plan.get("set_aside"):
        sa = str(plan["set_aside"]).lower().replace("(", "").replace(")", "")
        e["set_aside"] = [s["code"] for s in vocab.set_asides
                          if s["code"].lower() == sa or sa in (s["name"] or "").lower().replace("(", "").replace(")", "")]
    if not e["term"] and plan.get("term"):
        e["term"] = str(plan["term"])
    if e["pop"] == [] and "five states" in str(plan).lower():
        e["pop"] = list(FIVE)
    return e


def apply_plan(asker, q, e, scope, llm, t0):
    plan = llm.chat_json(system_prompt(), q)
    via = f"{llm.provider}:{llm.model}"
    shape = plan.get("shape")
    if shape in INTENTS:
        out = asker.run(q, shape, merge(e, plan, asker.vocab), scope, t0, via=via)
        out["llm_plan"] = plan
        return out
    out = {"question": q, "intent": "llm_cypher", "entities": e, "rows": [], "answer": None, "via": via, "llm_plan": plan,
           "kind": "set", "title": "Read-only Cypher written by the model"}
    try:
        cypher = read_only_guard(plan.get("cypher"))
        raw = asker.db.execute(cypher, {}).data()  # the connection is read-only too
    except WriteRefused as err:
        out["error"] = f"LLM query not run: {err}"
        out["ms"] = (time.perf_counter() - t0) * 1000
        return out
    except Exception as err:  # bad Cypher from the model
        out["error"] = f"LLM query failed in the graph: {str(err)[:200]}"
        out["ms"] = (time.perf_counter() - t0) * 1000
        return out
    first = next(iter(raw[0]), None) if raw else None
    rows = [{"answer": r.get("answer", r.get(first)), "path": r.get("path") or [], **r} for r in raw]
    out.update(cypher=cypher, params={}, rows=rows, answer=list(dict.fromkeys(str(r["answer"]) for r in rows)))
    if rows and not any(r["path"] for r in rows):
        out["warning"] = "The model's query returned no proof path; treat this answer as unproven."
    out["ms"] = (time.perf_counter() - t0) * 1000
    return out


# ---------------------------------------------------------------- `teaming report --llm`: the model fills the filter form only
def filter_prompt():
    from teaming.report import VOCAB
    naics = ", ".join(f"{c} ({d})" for c, d in VOCAB["naics"].items())
    sas = ", ".join(f"{c} ({d})" for c, d in VOCAB["set_asides"].items() if c != "NONE")
    return f"""You fill a search form for US federal contract market research. Never answer the question.
Reply with ONE JSON object and nothing else, using only these values:
{{"naics": [codes from: {naics}],
 "states": [place of performance, from: SD, MN, IA, NE, ND],
 "set_aside": [codes from: {sas}],
 "buyer": "a federal department or agency named in the question, or ''",
 "fy_from": 2024-2026 or null, "fy_to": 2024-2026 or null,
 "focus": one of overview, buyers, winners, set_asides, small, teaming}}
Leave a field empty when the question does not ask for it."""


def validate_filters(obj, names):
    """Keep only values the graph knows. The model can never add a filter the form does not have."""
    from teaming.report import VOCAB, org_aliases
    if not isinstance(obj, dict):
        return None
    out = {}
    lst = lambda v: v if isinstance(v, list) else ([v] if v else [])  # noqa: E731
    naics = [str(c) for c in lst(obj.get("naics")) if str(c) in VOCAB["naics"]]
    by_name = {n.lower(): c for c, n in VOCAB["states"].items()}
    states = []
    for s in lst(obj.get("states")):
        c = by_name.get(str(s).strip().lower(), str(s).strip().upper())
        if c in VOCAB["states"] and c not in states:
            states.append(c)
    sa = [str(s).upper() for s in lst(obj.get("set_aside")) if str(s).upper() in VOCAB["set_asides"] and str(s).upper() != "NONE"]
    if naics:
        out["naics"] = naics
    if states:
        out["states"] = states
    if sa:
        out["set_aside"] = sa
    buyer = str(obj.get("buyer") or "").strip().lower()
    if buyer:
        for label, code, name in names["orgs"]:
            if buyer in org_aliases(name):
                out["agency" if label == "Agency" else "subagency"] = code
                break
        else:  # a short name the question reader also knows ("VA", "Army", "Indian Health Service")
            for rx, label, code in VOCAB["agency_aliases"]:
                if re.search(rx, " " + buyer + " ", re.I):
                    out["agency" if label == "Agency" else "subagency"] = code
                    break
    for k in ("fy_from", "fy_to"):
        try:
            y = int(obj.get(k))
        except (TypeError, ValueError):
            continue
        if 2024 <= y <= 2026:
            out[k] = y
    return out or None


LOOPBACK = re.compile(r"^https?://(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(/|$)")


def fill_filters(question, names, llm=None):
    """The model only fills the filter form, and only a model on this machine is used: the question never leaves it."""
    llm = llm or LLM()
    if not LOOPBACK.match(llm.base or ""):
        raise SystemExit(f"report --llm uses a local model only; {llm.base or 'no URL'} is not 127.0.0.1/localhost "
                         "(set TEAMING_LLM_BASE_URL to a loopback address)")
    try:
        obj = llm.chat_json(filter_prompt(), question)
    except (SystemExit, ValueError):
        return None
    return validate_filters(obj, names)
