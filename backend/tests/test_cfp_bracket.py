from __future__ import annotations

from pathlib import Path
import sys

BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.core.cfp_bracket import build_bracket, playoff_round, playoff_seeds  # noqa: E402


def _team(tid, abbr, rank, home):
    return {"homeAway": "home" if home else "away", "team": {"id": tid, "abbreviation": abbr, "shortDisplayName": abbr}, "curatedRank": {"current": rank}}


TBD = {"homeAway": "away", "team": {"id": "-1", "abbreviation": "TBD"}, "curatedRank": {"current": 99}}


def _event(eid, note, date, home, away):
    return {"id": eid, "date": date, "status": {"type": {"state": "pre", "shortDetail": ""}},
            "competitions": [{"notes": [{"headline": note}], "competitors": [home, away], "broadcasts": [{"names": ["ESPN"]}]}]}


# the 2026-27 field as ESPN listed it on 2026-12-13 (team ids made up)
R1 = "College Football Playoff First Round Game"
EVENTS = [
    _event("r1a", R1, "2026-12-19T01:00Z", _team("byu", "BYU", 8, True), _team("iu", "IU", 9, False)),
    _event("r1b", R1, "2026-12-19T17:00Z", _team("tenn", "TENN", 6, True), _team("iowa", "IOWA", 11, False)),
    _event("r1c", R1, "2026-12-19T20:30Z", _team("tex", "TEX", 5, True), _team("bois", "BOIS", 12, False)),
    _event("r1d", R1, "2026-12-20T00:30Z", _team("mia", "MIA", 7, True), _team("ttu", "TTU", 10, False)),
    _event("qf1", "College Football Playoff Quarterfinal at the Chick-fil-A Peach Bowl", "2027-01-01T21:00Z", _team("uga", "UGA", 1, True), TBD),
    _event("qf4", "College Football Playoff Quarterfinal at the Rose Bowl Presented by Prudential", "2027-01-02T01:00Z", _team("wake", "WAKE", 4, True), TBD),
    _event("qf2", "College Football Playoff Quarterfinal at the Vrbo Fiesta Bowl", "2026-12-31T00:30Z", _team("utah", "UTAH", 2, True), TBD),
    _event("qf3", "College Football Playoff Quarterfinal at the Goodyear Cotton Bowl Classic", "2027-01-01T17:00Z", _team("nd", "ND", 3, True), TBD),
    _event("sf2", "College Football Playoff Semifinal at the Allstate Sugar Bowl", "2027-01-16T00:30Z", dict(TBD, homeAway="home"), TBD),
    _event("sf1", "College Football Playoff Semifinal at the Capital One Orange Bowl", "2027-01-15T00:30Z", dict(TBD, homeAway="home"), TBD),
    _event("f", "College Football Playoff National Championship Presented by AT&T", "2027-01-26T00:30Z", dict(TBD, homeAway="home"), TBD),
    _event("fcs", "FCS Championship - Semifinals", "2026-12-19T20:00Z", _team("sdst", "SDST", 99, True), _team("sdak", "SDAK", 99, False)),
]


def test_round_and_bowl_come_from_espns_game_name():
    assert playoff_round("College Football Playoff Quarterfinal at the Rose Bowl Presented by Prudential") == {
        "round": "QUARTERFINAL", "bowl": "Rose Bowl", "bowlLogo": "cfp/bowls/rose.png"}
    assert playoff_round("College Football Playoff First Round Game")["bowl"] == ""
    assert playoff_round("FCS Championship - Semifinals") is None
    assert playoff_round("Union Home Mortgage Gasparilla Bowl") is None


def test_twelve_teams_seeded_by_ranking():
    seeds = playoff_seeds(EVENTS)
    assert seeds == {"uga": 1, "utah": 2, "nd": 3, "wake": 4, "tex": 5, "tenn": 6, "mia": 7, "byu": 8, "iu": 9, "ttu": 10, "iowa": 11, "bois": 12}


def test_bracket_matches_espns_bracket():
    bracket = build_bracket(EVENTS, playoff_seeds(EVENTS), lambda team: f"logo/{team['id']}")
    left, right = bracket["sides"]
    assert [(q["qf"]["id"], q["r1"]["id"]) for q in left] == [("qf1", "r1a"), ("qf4", "r1c")]    # Georgia waits for 8/9, Wake Forest for 5/12
    assert [(q["qf"]["id"], q["r1"]["id"]) for q in right] == [("qf2", "r1d"), ("qf3", "r1b")]   # Utah waits for 7/10, Notre Dame for 6/11
    assert [s["bowl"] for s in bracket["semis"]] == ["Orange Bowl", "Sugar Bowl"]
    assert bracket["final"]["round"] == "NATIONAL CHAMPIONSHIP"
    assert left[0]["qf"]["teams"][0]["seed"] == 1 and left[0]["qf"]["teams"][1] is None
    assert left[0]["qf"]["bowlLogo"] == "cfp/bowls/peach.png"


def test_semifinal_follows_its_teams_once_known():
    events = [dict(e) for e in EVENTS]
    # Utah (2) and Notre Dame (3) won their quarterfinals: their semifinal goes on the right, whatever its date
    events[9] = _event("sf1", "College Football Playoff Semifinal at the Capital One Orange Bowl", "2027-01-15T00:30Z",
                       _team("utah", "UTAH", 2, True), _team("nd", "ND", 3, False))
    bracket = build_bracket(events, playoff_seeds(events), lambda team: "")
    assert [s["id"] for s in bracket["semis"]] == ["sf2", "sf1"]


def test_no_playoff_games_no_bracket():
    assert build_bracket([EVENTS[-1]], {}, lambda team: "") is None
