"""Free text -> standard tags, by keywords.

This runs when the person has not agreed to AI reading, and whenever the AI
reader (`ai_reader.py`) cannot answer. The triage rules only ever see validated
tags, never the raw text.
"""

from __future__ import annotations

import re

from .engine import load_graph
from .models import ParseResponse, Side


# The earliest mention wins, because people name where it starts before where it
# spreads. Ties go to the pattern listed first, so specific phrases sit on top.
REGION_PATTERNS: list[tuple[str, str]] = [
    ("left_shoulder", r"left shoulder|left arm|brachial"),
    ("cervical_spine", r"\bneck\b|cervical|nape"),
    ("chest_skin", r"skin (?:on|over|of) (?:my |the )?(?:chest|ribs)|(?:chest|rib) rash"),
    ("heart", r"\bheart\b"),
    ("lungs", r"\blungs?\b"),
    ("thigh", r"\bthighs?\b|\bhamstrings?\b|\bquads?\b|upper legs?\b"),
    ("knee", r"\bknees?\b|\bkneecaps?\b"),
    ("calf", r"\bcal(?:f|ves)\b|\bshins?\b|lower legs?\b"),
    ("foot", r"\bankles?\b|\bfoot\b|\bfeet\b|\bheels?\b|\btoes?\b|\bsoles?\b|achilles"),
    ("hip", r"\bhips?\b|\bbuttocks?\b"),
    ("chest_wall", r"\bchest\b|sternum|breastbone|\bribs?\b"),
    ("liver", r"\bliver\b|gall ?bladder|right (?:upper )?(?:abdomen|belly|tummy)|under (?:my )?right ribs"),
    ("kidneys", r"\bkidneys?\b|\bflanks?\b|\bloins?\b"),
    ("stomach", r"\bstomach\b|\btummy\b|\bbelly\b|abdom\w+|epigastr\w+"),
]

SENSATION_PATTERNS: dict[str, str] = {
    "sharp": r"\bsharp|stabb\w+|knife|piercing|shooting",
    "dull": r"\bdull\b|\bach(?:e|es|ing|y)\b|\bsore\w*",
    "radiating": r"radiat\w+|spread\w*|shooting|(?:goes|going|moves|moving|travels?|travell?ing) (?:down|up|to|into|through)",
    "numbness": r"\bnumb\w*|tingl\w+|pins and needles",
    "tightness": r"\btight\w*|squeez\w+|(?<!blood )pressure|crushing|heav(?:y|iness)|constrict\w*",
}

ASSOCIATED_PATTERNS: dict[str, str] = {
    "breathless": r"breathless\w*|short(?:ness)? of breath|(?:can'?t|cannot|hard to|trouble|difficulty) breath\w*",
    "sweating": r"sweat\w*|clammy",
    "nausea": r"nause\w+|vomit\w*|throw\w* up|feel\w* sick",
    "lightheaded": r"light-?\s?headed\w*|dizz\w+|faint\w*",
    "palpitations": r"palpitat\w+|racing heart|heart (?:is )?(?:racing|pounding|fluttering)",
    "fever": r"fever\w*|chills|high temperature",
    "cough": r"\bcough\w*",
    "blood": r"\bblood(?:y|ied)?\b(?! (?:pressure|sugar|test|tests|group|thinner))",
    "jaundice": r"jaundice|yellow (?:skin|eyes)",
    "urinary": r"(?:burning|pain\w*) (?:when |on )?(?:pee\w*|urinat\w+)|pee\w* (?:more )?often",
    "weakness": r"\bweak\w*",
    "clumsy_gait": r"clums\w+|unsteady|dropping things|trouble walking",
    "bladder_bowel": r"(?:can'?t|cannot|unable to|trouble|difficulty) (?:control\w*|hold\w*) (?:my |the )?(?:bladder|bowels?|pee|urine|wee|poo|stool)|\bwet(?:ting)? myself|\bsoiled myself|incontinen\w*|incontinen\w+|(?:lost|loss of|losing) (?:bladder|bowel)(?: or bowel)? control|(?:can'?t|cannot) (?:pee|urinate)",
    "rash": r"\brash\b|blister\w*",
    "injury": r"\binjur\w+|\bfell\b|\ba fall\b|\btwisted\b|\bsprain\w*|\btripped\b|\baccident\b|\bcrash\b",
    "severe": r"\bsevere\w*|worst|excruciating|unbearable|agoni\w+",
    "after_eating": r"(?:after|when) (?:i )?(?:eat\w*|meals?|food)",
    "worse_breathing": r"(?:when|as) i breathe|deep breath|breathing in",
    "worse_movement": r"(?:when|as) i (?:move|turn|lift|press)|with movement",
    "severe_headache": r"(?:bad|severe|terrible|worst) headache",
    "weight_loss": r"weight loss|los(?:t|ing) weight",
    "chest_pain": r"chest (?:also )?(?:pains?|hurts?|aches?|tight\w*|pressure|(?:is|feels?) (?:tight|heavy))|(?:pain|tight\w*|pressure) in (?:my |the )?chest",
    "swollen_leg": r"\bsw(?:oll|ell)\w*|puffed up",
    "warm_red": r"\bred(?:ness)?\b|\bhot\b|\bwarm\b|discolou?red|\bpurple\b",
    "cold_limb": r"(?<!\ba )\bcold\b(?! sweat)|\bpale\b|\bblue\b|\bgr[ae]y\b|turned white",
    "no_weight": r"(?:can'?t|cannot|can not|unable to|couldn'?t|barely|hurts to) (?:\w+ )?(?:walk|stand|(?:put|bear|take)(?: \w+){0,2} weight)",
    "looks_broken": r"bone (?:is )?(?:sticking|showing|poking)|(?:heard|felt) (?:a|it) (?:\w+ )?(?:snap|crack|pop)|deform\w*|odd angle|wrong way|out of shape|(?:looks|is|it'?s) broken",
    "knee_locks": r"\block(?:s|ed|ing)\b|g(?:ives?|iving|ave) way|\bbuckl\w+",
    "walking_pain": r"(?:when|while|after|if) (?:i(?:'m)? )?walk\w*",
    "saddle_numb": r"numb\w*[^.;,!?]{0,30}(?:groin|genital\w*|bottom|saddle|private parts|between my legs)|(?:groin|genitals?|bottom|private parts) (?:is |are |feels? |went |has gone )*numb",
    "face_droop": r"\bface\b[^.;,!?]{0,30}(?:droop\w*|dropped|fallen)|droop\w*[^.;,!?]{0,20}(?:face|mouth)|facial droop\w*",
    "slurred_speech": r"\bslur\w*|(?:can'?t|cannot|trouble|difficulty|struggling to) (?:speak\w*|talk\w*|(?:find|get)\w* (?:my |the )?words)",
    "one_side_weak": r"(?:weak|numb|paraly[sz])\w*[^.;,!?]{0,25}(?:one|left|right) side of (?:my |the )?(?:body|face)|(?:weak|numb)\w* (?:on|down) (?:one|my left|my right) side|(?:one|left|right) side (?:of my body )?(?:is|has gone|went|feels) (?:\w+ )?(?:weak|numb|paraly[sz]ed)",
    "sight_loss": r"(?:lost|loss of|losing) (?:my |the |all )?(?:sight|vision|eyesight)|(?:can'?t|cannot|couldn'?t) see\b|(?:gone|went) blind",
    "confusion": r"\bconfus(?:ed|ion)\b(?! (?:about|by|why|what|as to|which))|disorient\w+|making no sense",
    "seizure": r"\bseizures?\b|\bconvuls\w+|(?:had|having) a fit\b",
    "struggling_breathe": r"struggl\w+ (?:to|for) breath\w*|gasping|\bchoking\b|fighting for breath|(?:can'?t|cannot) (?:breathe\b|get (?:my|any|enough) (?:breath|air))",
    "throat_swelling": r"(?:tongue|lips?|throat|mouth)[^.;,!?]{0,20}\bsw(?:oll|ell)\w*|\bsw(?:oll|ell)\w*(?: up)? (?:tongue|lips?|throat|mouth)|throat (?:is )?closing",
    "rash_no_fade": r"(?:rash|spots)[^.;!?]{0,40}(?:doesn'?t|does not|don'?t|do not|won'?t|not|isn'?t) (?:fad\w+|disappear\w*|go(?:ing)? away when)|non-?\s?fading rash",
    "blood_cough_vomit": r"(?:cough|spit|vomit|throw|bring|puk)\w*(?: \w+){0,2} blood\b(?! (?:pressure|sugar))|blood in (?:my |the )?(?:vomit|sick|phlegm|spit|sputum|mucus)|coffee[- ]grounds?",
    "heavy_bleeding": r"bleed\w* (?:very )?(?:heav\w+|a lot|badly|non-?\s?stop)|heavy bleeding|(?:won'?t|can'?t|doesn'?t) stop (?:the )?bleed\w*|bleeding (?:that )?(?:won'?t|will not|doesn'?t|does not) stop|(?:pouring|gushing|losing a lot of) blood",
    "self_harm": r"suicid\w*|kill(?:ing)? myself|end(?:ing)? (?:my (?:own )?life|it all)|self[- ]?harm\w*|harm(?:ed|ing)? myself|(?:want|going|thinking|thoughts|urge)\w*(?: \w+){0,2} (?:hurt|harm|cut)\w* myself|(?:want|wish\w*|wanted) to die|(?:don'?t|do not) want to (?:live|be alive|be here|exist|wake up)|better off dead|tak(?:e|ing) my (?:own )?life",
}
# Here "not" is part of the sign itself, so it does not mean that the sign is absent.
NOT_INSIDE = {"rash_no_fade", "self_harm", "heavy_bleeding"}

LEGS = {"hip", "thigh", "knee", "calf", "foot"}
CHEST = {"chest_skin", "chest_wall", "heart", "lungs"}
LEG_WORD = re.compile(r"\blegs?\b|" + "|".join(p for r, p in REGION_PATTERNS if r in LEGS))
# Common words such as "red" or "cold" say something about a leg only if one is meant.
LEG_TAGS = {
    "swollen_leg", "warm_red", "cold_limb", "no_weight", "looks_broken", "knee_locks", "walking_pain",
}

# "my left knee", "both of my knees", "the back of my right calf"
SIDE_BEFORE = re.compile(
    r"\b(left|right|both)(?:\s+of)?(?:\s+(?:my|the))?(?:\s+(?:upper|lower|inner|outer|front|back|big|whole))?\s+$"
)
SIDE_AFTER = re.compile(r"^\w*\s+(?:is |are |hurts? )?(?:on|in) (?:my |the )?(left|right|both)\b")
PLURAL = re.compile(r"(?:knees|calves|shins|thighs|hamstrings|quads|hips|buttocks|ankles|feet|heels|legs)$")

ONSET_PATTERNS = {
    "sudden": r"sudden\w*|all at once|out of nowhere",
    "gradual": r"gradual\w*|slowly|over time|crept",
}
DURATION_PATTERNS = {
    "months": r"\bmonths?\b|\byears?\b",
    "weeks": r"\bweeks?\b",
    "days": r"\bdays?\b|yesterday",
    "hours": r"\bhours?\b|this morning|since last night",
    "minutes": r"\bminutes?\b|just now|just started",
}

# A negator counts only inside the same clause, at most three words before the hit.
# "and" ends a clause so that "doesn't go away and spreads" keeps "spreads".
NEGATION = re.compile(
    r"\b(?:no|not|without|never|denies|deny|isn'?t|doesn'?t|don'?t|didn'?t|haven'?t|hasn'?t)"
    r"(?:\s+[\w'-]+){0,3}\s*$"
)
INNER_NOT = re.compile(r"\b(?:not|isn'?t|aren'?t|never)\b")  # "my tongue is not swollen"
CLAUSE_BREAK = re.compile(r"[.;,!?\n]|\band\b|\bbut\b|\bhowever\b|\balthough\b")


class KeywordParser:
    engine = "keyword-stub"

    @staticmethod
    def _state(text: str, pattern: str, not_inside: bool = False) -> str | None:
        """'present' if any mention is affirmed, 'negated' if all are, else None."""
        state = None
        for hit in re.finditer(pattern, text):
            clause = CLAUSE_BREAK.split(text[: hit.start()])[-1]
            inner = not not_inside and INNER_NOT.search(hit.group())
            if not NEGATION.search(clause) and not inner:
                return "present"
            state = "negated"
        return state

    @staticmethod
    def _first_region(text: str) -> str | None:
        hits = []
        for order, (region_id, pattern) in enumerate(REGION_PATTERNS):
            for hit in re.finditer(pattern, text):
                clause = CLAUSE_BREAK.split(text[: hit.start()])[-1]
                if not NEGATION.search(clause):
                    hits.append((hit.start(), order, region_id))
                    break
        return min(hits)[2] if hits else None

    @staticmethod
    def _side(text: str, region_id: str | None) -> Side | None:
        """Left, right or both, read only from the words around the region."""
        if region_id is None:
            pattern = r"\blegs?\b"
        elif next(r.paired for r in load_graph().regions if r.id == region_id):
            pattern = dict(REGION_PATTERNS)[region_id]
        else:
            return None
        sides = set()
        for hit in re.finditer(pattern, text):
            clause = CLAUSE_BREAK.split(text[: hit.start()])[-1]
            if NEGATION.search(clause):
                continue
            near = SIDE_BEFORE.search(clause) or SIDE_AFTER.search(text[hit.end() :])
            if near:
                sides.add(near.group(1))
            elif PLURAL.search(hit.group()):
                sides.add("both")
        if not sides and region_id in LEGS:
            return KeywordParser._side(text, None)  # "my left leg, just below the knee"
        if len(sides) > 1:
            return "both"
        return sides.pop() if sides else None

    def parse(self, text: str) -> ParseResponse:
        lowered = text.lower().replace("\u2019", "'")
        negated: list[str] = []

        def collect(patterns: dict[str, str]) -> list[str]:
            present = []
            for tag, pattern in patterns.items():
                state = self._state(lowered, pattern, tag in NOT_INSIDE)
                if state == "present":
                    present.append(tag)
                elif state == "negated":
                    negated.append(tag)
            return present

        def first(patterns: dict[str, str]) -> str | None:
            return next((k for k, p in patterns.items() if self._state(lowered, p) == "present"), None)

        region_id = self._first_region(lowered)
        associated = collect(ASSOCIATED_PATTERNS)
        drop: set[str] = set()
        if region_id and not LEG_WORD.search(lowered):
            drop |= LEG_TAGS
        if region_id in CHEST:
            drop.add("chest_pain")  # That is the region itself.
        if "throat_swelling" in associated and region_id not in LEGS:
            drop.add("swollen_leg")
        negated = [t for t in negated if t not in drop]

        return ParseResponse(
            engine=self.engine,
            region_id=region_id,
            side=self._side(lowered, region_id),
            area="legs" if region_id is None and re.search(r"\blegs?\b", lowered) else None,
            sensations=collect(SENSATION_PATTERNS),
            associated=[t for t in associated if t not in drop],
            onset=first(ONSET_PATTERNS),
            duration=first(DURATION_PATTERNS),
            negated=negated,
        )
