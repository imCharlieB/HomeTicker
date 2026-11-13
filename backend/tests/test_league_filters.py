from __future__ import annotations

from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys


BACKEND_ROOT = Path(__file__).resolve().parents[1]
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.api.espn import scoreboard as espn
from app.core.groups_util import build_team_group_memberships_from_standings as _build_memberships


def _event(*, away: dict, home: dict, state: str = "pre", completed: bool = False, date: datetime | None = None) -> dict:
    event_date = (date or datetime.now().astimezone()).isoformat()
    return {
        "date": event_date,
        "status": {
            "type": {
                "state": state,
                "completed": completed,
            }
        },
        "competitions": [
            {
                "competitors": [
                    {"team": away},
                    {"team": home},
                ]
            }
        ],
    }


def test_group_filter_allows_nfc_south_matchups() -> None:
    standings_children = [
        {
            "id": "nfc",
            "name": "NFC",
            "children": [
                {
                    "id": "south",
                    "name": "NFC South",
                    "standings": {
                        "entries": [
                            {"team": {"id": "27"}},  # Tampa Bay Buccaneers
                            {"team": {"id": "1"}},   # Atlanta Falcons
                        ]
                    },
                },
                {
                    "id": "east",
                    "name": "NFC East",
                    "standings": {
                        "entries": [
                            {"team": {"id": "6"}},   # Dallas Cowboys
                            {"team": {"id": "21"}},  # Philadelphia Eagles
                        ]
                    },
                },
            ],
        }
    ]

    memberships = _build_memberships(standings_children)
    included_groups = {"nfc:south"}

    south_vs_east = _event(
        away={"id": "27", "abbreviation": "TB", "slug": "tampa-bay-buccaneers"},
        home={"id": "6", "abbreviation": "DAL", "slug": "dallas-cowboys"},
    )
    east_vs_east = _event(
        away={"id": "6", "abbreviation": "DAL", "slug": "dallas-cowboys"},
        home={"id": "21", "abbreviation": "PHI", "slug": "philadelphia-eagles"},
    )

    assert espn._event_matches_group_filter(south_vs_east, included_groups, memberships)
    assert not espn._event_matches_group_filter(east_vs_east, included_groups, memberships)


def test_team_filter_supports_id_abbreviation_and_slug() -> None:
    event = _event(
        away={"id": "110", "abbreviation": "NYY", "slug": "new-york-yankees", "displayName": "New York Yankees"},
        home={"id": "111", "abbreviation": "BOS", "slug": "boston-red-sox", "displayName": "Boston Red Sox"},
    )

    assert espn._event_matches_team_filter(event, {"110"})
    assert espn._event_matches_team_filter(event, {"nyy"})
    assert espn._event_matches_team_filter(event, {"new-york-yankees"})
    assert not espn._event_matches_team_filter(event, {"sea"})


def test_today_filter_uses_local_date_semantics_for_non_baseball() -> None:
    now_local = datetime.now().astimezone()
    today_event = _event(
        away={"id": "114", "abbreviation": "CLE"},
        home={"id": "116", "abbreviation": "DET"},
        date=now_local,
    )
    yesterday_event = _event(
        away={"id": "114", "abbreviation": "CLE"},
        home={"id": "116", "abbreviation": "DET"},
        date=now_local - timedelta(days=1),
    )

    assert espn._event_matches_game_filter(
        today_event,
        "today",
        sport="football",
        week_filter_applied=False,
    )
    assert not espn._event_matches_game_filter(
        yesterday_event,
        "today",
        sport="football",
        week_filter_applied=False,
    )


def test_baseball_today_filter_keeps_espn_slate() -> None:
    yesterday_event = _event(
        away={"id": "114", "abbreviation": "CLE"},
        home={"id": "116", "abbreviation": "DET"},
        date=datetime(2026, 5, 24, 16, 15),
    )

    assert espn._event_matches_game_filter(
        yesterday_event,
        "today",
        sport="baseball",
        week_filter_applied=False,
    )


def test_event_older_than_seven_days_is_stale() -> None:
    now = datetime(2026, 11, 12, 12, tzinfo=timezone.utc)
    assert espn._event_is_stale({"date": "2026-10-29T00:00Z"}, now)        # the World Series, two weeks ago
    assert not espn._event_is_stale({"date": "2026-11-08T20:00Z"}, now)    # NASCAR finale, four days ago
    assert not espn._event_is_stale({"date": "2026-11-20T00:00Z"}, now)    # upcoming
    assert not espn._event_is_stale({}, now)                                # no date: keep it


def _title_event(note: str, *, date: str, a: tuple, h: tuple, series: dict | None = None, season: int = 2026) -> dict:
    comp = {
        "notes": [{"type": "event", "headline": note}],
        "competitors": [
            {"homeAway": "away", "score": a[2], "winner": a[3], "team": {"id": a[0], "abbreviation": a[1], "displayName": a[1] + " team"}},
            {"homeAway": "home", "score": h[2], "winner": h[3], "team": {"id": h[0], "abbreviation": h[1], "displayName": h[1] + " team"}},
        ],
    }
    if series:
        comp["series"] = series
    return {"date": date, "season": {"year": season}, "status": {"type": {"state": "post", "completed": True}}, "competitions": [comp]}


def test_champion_from_deciding_series_game() -> None:
    series = {"completed": True, "summary": "MIL wins series 4-1", "competitors": [{"id": "30", "wins": 1}, {"id": "8", "wins": 4}]}
    ev = _title_event("World Series - Game 5", date="2026-10-29T00:00Z", a=("8", "MIL", "6", True), h=("30", "TB", "2", False), series=series)
    g = espn.champion_game_from_events([ev], sport="baseball", league="mlb", league_id="mlb")
    assert g["state"] == "champion" and g["title"] == "2026 World Series Champions"
    assert (g["teams"]["home"]["abbreviation"], g["teams"]["home"]["score"]) == ("MIL", "4")
    assert (g["teams"]["away"]["abbreviation"], g["teams"]["away"]["score"]) == ("TB", "1")


def test_series_game_that_did_not_decide_it_gives_no_champion() -> None:
    series = {"completed": False, "summary": "NY leads series 3-1", "competitors": [{"id": "18", "wins": 3}, {"id": "24", "wins": 1}]}
    ev = _title_event("NBA Finals - Game 4", date="2026-06-12T00:30Z", a=("24", "SA", "106", False), h=("18", "NY", "107", True), series=series)
    assert espn.champion_game_from_events([ev], sport="basketball", league="nba", league_id="nba") is None


def test_champion_from_single_title_game() -> None:
    sb = _title_event("Super Bowl LX", date="2026-02-08T23:30Z", a=("17", "NE", "13", False), h=("26", "SEA", "29", True), season=2025)
    g = espn.champion_game_from_events([sb], sport="football", league="nfl", league_id="nfl")
    assert g["title"] == "Super Bowl LX Champions" and g["teams"]["home"]["abbreviation"] == "SEA" and g["teams"]["home"]["score"] == "29"
    cfp = _title_event("College Football Playoff National Championship Presented by AT&T", date="2026-01-20T00:30Z",
                       a=("2390", "MIA", "21", False), h=("84", "IU", "27", True), season=2025)
    g = espn.champion_game_from_events([cfp], sport="football", league="college-football", league_id="college-football")
    assert g["title"] == "2025 National Champions" and g["teams"]["home"]["abbreviation"] == "IU"


def test_champion_titles() -> None:
    assert espn._champion_title("NBA Finals - Game 5", 2026) == "2026 NBA Champions"
    assert espn._champion_title("Stanley Cup Final - Game 6", 2026) == "2026 Stanley Cup Champions"


def test_regular_season_game_is_not_a_title_game() -> None:
    ev = _title_event("", date="2026-09-28T00:30Z", a=("1", "AAA", "1", False), h=("2", "BBB", "2", True))
    assert espn.champion_game_from_events([ev], sport="baseball", league="mlb", league_id="mlb") is None
