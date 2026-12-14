from datetime import datetime

from fastapi.testclient import TestClient
from graphql import get_introspection_query

from insights import demo_data as demo
from insights import metrics
from insights.app import build_service, create_app
from insights.service import InsightsService
from insights.sources.fixtures import FixtureSource

QUERY = """
query($org: ID!, $start: Date!, $end: Date!) {
  orgMetrics(orgId: $org, start: $start, end: $end) {
    orgId start end staleSources
    incidents { total open timeToResolve { sampleSize medianMinutes } weekly { weekStart count partial } }
    delivery { deploys changeFailureRate }
    onCall { pages offHoursPages actionableShare noisiestAlerts { alertName pages } }
    support { requests resolutionRate firstResponse { medianMinutes } }
    insights { id level title detail }
  }
}
"""

client = TestClient(create_app())


def run(org, start="2026-08-03", end="2026-10-12", api=client):
    r = api.post("/graphql", json={"query": QUERY, "variables": {"org": org, "start": start, "end": end}})
    assert r.status_code == 200
    return r.json()


def test_org_metrics_over_http():
    body = run("payments")
    assert "errors" not in body
    data = body["data"]["orgMetrics"]
    assert data["incidents"]["total"] == 14
    assert data["onCall"]["noisiestAlerts"][0]["alertName"] == "PaymentsLatencyHigh"


def test_unknown_org_is_null_not_an_error():
    assert run("nope") == {"data": {"orgMetrics": None}}


def test_bad_window_errors_without_nulling_other_fields():
    body = client.post(
        "/graphql",
        json={
            "query": '{ orgs { id } bad: orgMetrics(orgId: "payments", '
            'start: "2026-09-02", end: "2026-09-01") { orgId } }'
        },
    ).json()
    assert body["data"]["bad"] is None and len(body["data"]["orgs"]) == 3
    assert "end must be after start" in body["errors"][0]["message"]


def test_unexpected_errors_are_masked():
    class Broken(FixtureSource):
        def incidents(self, *args):
            raise RuntimeError("internal detail")

    body = run("payments", api=TestClient(create_app(InsightsService(Broken()))))
    assert body["data"]["orgMetrics"] is None
    assert body["errors"][0]["message"] == "Unexpected error."


def test_invalid_date_explains_itself():
    body = run("payments", start="2026-13-01")
    assert "month must be in 1..12" in body["errors"][0]["message"]


def test_too_many_aliases_are_rejected():
    # Each alias reruns the resolver, so aliases are how one request multiplies its cost.
    query = "{ " + " ".join(f"a{i}: orgs {{ id }}" for i in range(11)) + " }"
    body = client.post("/graphql", json={"query": query}).json()
    assert body["data"] is None and "aliases" in body["errors"][0]["message"]


def test_graphiql_introspection_is_within_the_limits():
    assert "errors" not in client.post("/graphql", json={"query": get_introspection_query(descriptions=True)}).json()


def test_snapshot_data_is_read_as_of_its_snapshot_time(monkeypatch, tmp_path):
    # Otherwise every sync in a fixed snapshot looks stale against the wall clock.
    data = tmp_path / "snapshot.json"
    data.write_text(
        '{"as_of": "2026-10-26T06:00:00+00:00", "orgs": [], "incidents": [], "deploys": [], "pages": [], '
        '"support_requests": []}'
    )
    monkeypatch.setenv("INSIGHTS_DATA", str(data))
    assert build_service().now().isoformat() == "2026-10-26T06:00:00+00:00"


demo_client = TestClient(create_app(InsightsService(FixtureSource(demo.TARGET), now=demo.AS_OF)))

DETAIL_QUERY = """
query($org: ID!, $limit: Int!) {
  orgMetrics(orgId: $org, start: "2026-07-27", end: "2026-10-26") {
    delivery { deployFrequency { value sampleSize levels2024 } leadTime { value levels2024 } recoveryTime { value } }
    weekly { weekStart partial deploys incidents pages offHoursPages timeToResolve { medianMinutes } }
    recentIncidents(limit: $limit) { id orgId severity service title startedAt resolvedAt }
    onCall { byHour { weekday hour pages } }
    slos { id status budgetRemaining burnRate3d daily { day budgetRemaining } }
    syncs { stream lastSyncedAt stale }
    children { orgId incidents { total } }
  }
}
"""


def detail(org, limit=2):
    return demo_client.post("/graphql", json={"query": DETAIL_QUERY, "variables": {"org": org, "limit": limit}}).json()


def test_trends_dora_slos_and_children_over_http():
    body = detail("eng")
    assert "errors" not in body
    m = body["data"]["orgMetrics"]
    assert len(m["weekly"]) == 13 and not any(w["partial"] for w in m["weekly"])
    assert len(m["onCall"]["byHour"]) == 168
    assert [c["orgId"] for c in m["children"]] == [t.id for t in demo.TEAMS]
    assert sum(c["incidents"]["total"] for c in m["children"]) == sum(w["incidents"] for w in m["weekly"])
    first, second = (datetime.fromisoformat(i["startedAt"]) for i in m["recentIncidents"])
    assert first >= second
    assert {s["stream"]: s["stale"] for s in m["syncs"]} == {
        "incidents": False,
        "deploys": False,
        "pages": False,
        "support": True,
        "slis": False,
    }
    lead = m["delivery"]["leadTime"]
    assert 24 * 60 <= lead["value"] < 7 * 24 * 60 and lead["levels2024"] == ["HIGH"]  # one day to one week
    assert [s["id"] for s in m["slos"]] == sorted(f"{t.id}-{t.services[0]}" for t in demo.TEAMS)


def test_error_budget_insights_name_their_slo_by_id():
    # The UI reads an SLO as at risk when an insight "error-budget:<SLO id>" exists, so the id is a contract,
    # and the insight must appear for exactly the SLOs with a quarter of their budget or less.
    query = """{ orgMetrics(orgId: "eng", start: "2026-07-27", end: "2026-10-26") {
        insights { id } slos { id budgetRemaining } } }"""
    m = demo_client.post("/graphql", json={"query": query}).json()["data"]["orgMetrics"]
    flagged = {i["id"].removeprefix("error-budget:") for i in m["insights"] if i["id"].startswith("error-budget:")}
    low = {s["id"] for s in m["slos"] if s["budgetRemaining"] is not None and s["budgetRemaining"] <= 0.25}
    assert flagged == low == {"identity-auth"}


SERVICES_QUERY = """
query($org: ID!) {
  orgMetrics(orgId: $org, start: "2026-07-27", end: "2026-10-26") {
    delivery { deploys changeFailureRate deployFrequency { value sampleSize } }
    incidents { total open }
    services {
      service orgId deploys failedDeploys changeFailureRate incidents openIncidents
      deployFrequency { value sampleSize levels2024 }
      leadTime { value sampleSize levels2024 }
      recoveryTime { value sampleSize levels2024 }
      timeToResolve { sampleSize medianMinutes p90Minutes }
    }
  }
}
"""


def test_services_break_the_org_numbers_down_over_http():
    for org in ["eng", *(t.id for t in demo.TEAMS)]:
        body = demo_client.post("/graphql", json={"query": SERVICES_QUERY, "variables": {"org": org}}).json()
        assert "errors" not in body
        m = body["data"]["orgMetrics"]
        rows, delivery = m["services"], m["delivery"]
        teams = [t for t in demo.TEAMS if org in ("eng", t.id)]
        assert [r["service"] for r in rows] == sorted(s for t in teams for s in t.services)
        assert {r["service"]: r["orgId"] for r in rows} == {s: t.id for t in teams for s in t.services}
        assert sum(r["deploys"] for r in rows) == delivery["deploys"]
        assert round(sum(r["failedDeploys"] for r in rows) / delivery["deploys"], 4) == delivery["changeFailureRate"]
        assert sum(r["incidents"] for r in rows) == m["incidents"]["total"]
        assert sum(r["openIncidents"] for r in rows) == m["incidents"]["open"]
        frequencies = [r["deployFrequency"]["value"] for r in rows]
        org_frequency = delivery["deployFrequency"]
        # The org's value is the median of the services', taken before rounding: equal to the last digit.
        assert abs(metrics.median(frequencies) - org_frequency["value"]) <= 0.001
        assert len(frequencies) == org_frequency["sampleSize"]
        for r in rows:
            assert r["deployFrequency"]["sampleSize"] == r["deploys"]  # a rate's sample is its deploys
            assert r["deployFrequency"]["levels2024"]  # DORA's levels describe one service
            assert r["leadTime"]["sampleSize"] <= r["deploys"] and r["timeToResolve"]["sampleSize"] <= r["incidents"]


def test_services_cost_nothing_unless_selected(monkeypatch):
    calls = []
    real = metrics.by_service
    monkeypatch.setattr(metrics, "by_service", lambda *a: calls.append(1) or real(*a))
    demo_client.post("/graphql", json={"query": DETAIL_QUERY, "variables": {"org": "eng", "limit": 2}})
    assert calls == []
    demo_client.post("/graphql", json={"query": SERVICES_QUERY, "variables": {"org": "eng"}})
    assert calls == [1]


def test_each_report_is_computed_once_per_request():
    calls = []

    class Counting(InsightsService):
        def report(self, *args):
            calls.append(args[0])
            return super().report(*args)

    query = " ".join(
        f'{alias}: orgMetrics(orgId: "eng", start: "2026-09-07", end: "2026-10-05") {{ children {{ orgId }} }}'
        for alias in ("a", "b")
    )
    TestClient(create_app(Counting(FixtureSource()))).post("/graphql", json={"query": "{" + query + "}"})
    assert sorted(calls) == ["eng", "payments", "search"]


def test_recent_incidents_limit_is_bounded():
    for limit in (0, 101):
        assert "limit must be between 1 and 100" in detail("payments", limit)["errors"][0]["message"]


def test_healthz():
    assert client.get("/healthz").json() == {"ok": True}
