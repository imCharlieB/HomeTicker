"""College Football Playoff: the bracket card, each team's seed and each game's round, built from the events ESPN's college football scoreboard
already returns (no extra calls, nothing stored).

- Playoff games are the ones ESPN names "College Football Playoff ..." (the FCS playoff is named differently and is left alone).
- Seeds: ESPN sends none, so the 12 playoff teams are ordered by ESPN's ranking on the game (the CFP ranking, which is how the field is seeded).
- Bracket: seeds 1-4 wait in the quarterfinals for the 8/9, 5/12, 7/10 and 6/11 winners; the 1 and 4 sides meet in one semifinal, 2 and 3 in
  the other. Before the semifinal teams are known, the earlier semifinal is put on the 1/4 side.
- Bowl logos ship with the app in logos/cfp/bowls/ (ESPN's own artwork; its game data does not say which logo belongs to which bowl).
"""

from __future__ import annotations

from typing import Any, Callable

PLAYOFF_NAME = "college football playoff"
ROUNDS = (
    ("first round", "FIRST ROUND"),
    ("quarterfinal", "QUARTERFINAL"),
    ("semifinal", "SEMIFINAL"),
    ("national championship", "NATIONAL CHAMPIONSHIP"),
)
BOWLS = ("Rose", "Peach", "Cotton", "Fiesta", "Orange", "Sugar")   # the six bowls that host playoff games; logos/cfp/bowls/{name}.png
FEEDERS = {1: (8, 9), 4: (5, 12), 2: (7, 10), 3: (6, 11)}


def event_note(event: dict) -> str:
    comps = event.get("competitions") or [{}]
    notes = (comps[0] or {}).get("notes") or [{}]
    return str((notes[0] or {}).get("headline") or "")


def is_playoff(event: dict) -> bool:
    return PLAYOFF_NAME in event_note(event).lower()


def playoff_round(note: str) -> dict[str, str] | None:
    """'College Football Playoff Quarterfinal at the Rose Bowl Presented by Prudential' -> {round: QUARTERFINAL, bowl: Rose Bowl, bowlLogo}."""
    text = str(note or "").lower()
    if PLAYOFF_NAME not in text:
        return None
    label = next((name for key, name in ROUNDS if key in text), "")
    bowl = next((b for b in BOWLS if f"{b.lower()} bowl" in text), "")
    return {
        "round": label,
        "bowl": f"{bowl} Bowl" if bowl else "",
        "bowlLogo": f"cfp/bowls/{bowl.lower()}.png" if bowl else "",
    }


def _rank(competitor: dict) -> int:
    rank = (competitor.get("curatedRank") or {}).get("current")
    return rank if isinstance(rank, int) and 0 < rank < 99 else 99


def _known(team: dict) -> bool:
    tid = str(team.get("id") or "")
    return bool(tid) and tid != "-1" and str(team.get("abbreviation") or "").upper() != "TBD"


def playoff_seeds(events: list[dict]) -> dict[str, int]:
    """{team_id: seed} for the teams in the first round and quarterfinals, seeded 1-12 by ESPN's ranking."""
    best: dict[str, int] = {}
    for event in events or []:
        info = playoff_round(event_note(event))
        if not info or info["round"] not in ("FIRST ROUND", "QUARTERFINAL"):
            continue
        for c in ((event.get("competitions") or [{}])[0] or {}).get("competitors") or []:
            team = c.get("team") or {}
            if _known(team):
                tid = str(team["id"])
                best[tid] = min(best.get(tid, 99), _rank(c))
    ordered = sorted(best, key=lambda tid: (best[tid], tid))
    return {tid: i + 1 for i, tid in enumerate(ordered[:12])}


def build_bracket(events: list[dict], seeds: dict[str, int], logo_for: Callable[[dict], str], season: Any = None) -> dict[str, Any] | None:
    """The bracket card (a game with state 'bracket'), or None when the scoreboard holds no playoff games."""
    games: list[dict] = []
    for event in events or []:
        info = playoff_round(event_note(event))
        if not info or not info["round"]:
            continue
        comp = (event.get("competitions") or [{}])[0] or {}
        teams = []
        # home first, so the bracket rows read top (seeded team) to bottom
        for c in sorted(comp.get("competitors") or [], key=lambda c: c.get("homeAway") != "home"):
            team = c.get("team") or {}
            if not _known(team):
                teams.append(None)
                continue
            tid = str(team["id"])
            teams.append({
                "id": tid, "name": str(team.get("shortDisplayName") or team.get("displayName") or team.get("abbreviation") or ""),
                "abbreviation": str(team.get("abbreviation") or ""), "logo": logo_for(team), "seed": seeds.get(tid),
                "score": str(c.get("score") or ""), "winner": bool(c.get("winner")),
            })
        while len(teams) < 2:
            teams.append(None)
        status = ((event.get("status") or {}).get("type") or {})
        games.append({
            "id": str(event.get("id") or ""), **info, "date": str(event.get("date") or ""),
            "state": str(status.get("state") or "pre"), "detail": str(status.get("shortDetail") or ""),
            "tv": ", ".join(n for b in comp.get("broadcasts") or [] for n in (b.get("names") or [])),
            "teams": teams[:2],
        })
    if not games:
        return None

    def seeds_in(game: dict | None) -> set[int]:
        return {t["seed"] for t in (game or {}).get("teams") or [] if t and t.get("seed")}

    first = [g for g in games if g["round"] == "FIRST ROUND"]
    quarters = [g for g in games if g["round"] == "QUARTERFINAL"]
    semis = sorted([g for g in games if g["round"] == "SEMIFINAL"], key=lambda g: g["date"])
    final = next((g for g in games if g["round"] == "NATIONAL CHAMPIONSHIP"), None)

    def quarter_for(top: int) -> dict | None:
        # the quarterfinal the top seed plays in (or, once it is out, the one its first-round opponents feed)
        wanted = {top, *FEEDERS[top]}
        return next((g for g in quarters if top in seeds_in(g)), None) or next((g for g in quarters if seeds_in(g) & wanted), None)

    def first_for(top: int) -> dict | None:
        return next((g for g in first if seeds_in(g) & set(FEEDERS[top])), None)

    sides = [[{"qf": quarter_for(s), "r1": first_for(s)} for s in pair] for pair in ((1, 4), (2, 3))]
    # semifinal for each side: by its teams once they are known, otherwise the earlier date goes on the 1/4 side
    side_seeds = [{1, 4, 5, 8, 9, 12}, {2, 3, 6, 7, 10, 11}]
    ordered_semis: list[dict | None] = [None, None]
    for semi in semis:
        known = seeds_in(semi)
        idx = 0 if known & side_seeds[0] else 1 if known & side_seeds[1] else None
        if idx is not None and ordered_semis[idx] is None:
            ordered_semis[idx] = semi
    for semi in semis:
        if semi not in ordered_semis:
            slot = ordered_semis.index(None) if None in ordered_semis else None
            if slot is not None:
                ordered_semis[slot] = semi
    return {
        "id": "cfp-bracket", "gameId": "cfp-bracket", "state": "bracket", "title": "College Football Playoff", "season": season,
        "sides": sides, "semis": ordered_semis, "final": final, "teams": {"away": {}, "home": {}},
    }
