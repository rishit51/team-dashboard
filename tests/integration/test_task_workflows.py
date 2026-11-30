from datetime import timedelta

import pytest
from sqlalchemy import text

pytestmark = pytest.mark.anyio


async def register(client, name):
    email = f"{name}@example.com"
    response = await client.post(
        "/auth/register",
        json={
            "email": email,
            "password": "a-long-test-password",
            "name": name,
        },
    )
    assert response.status_code == 201, response.text
    user = response.json()
    response = await client.post(
        "/auth/login",
        data={
            "username": email,
            "password": "a-long-test-password",
        },
    )
    assert response.status_code == 200, response.text
    return user, {"Authorization": f"Bearer {response.json()['access_token']}"}


async def project(client, headers, name="Project"):
    response = await client.post(
        "/projects", headers=headers, json={"name": name, "description": ""}
    )
    assert response.status_code == 201, response.text
    return f"/projects/{response.json()['id']}"


async def create_task(client, headers, base, **fields):
    response = await client.post(
        f"{base}/tasks", headers=headers, json={"title": "Task", **fields}
    )
    assert response.status_code == 201, response.text
    return response.json()


async def test_task_lifecycle_assignment_and_audit_with_real_authentication(api_client):
    client, _ = api_client
    _, manager = await register(client, "manager")
    member_user, member = await register(client, "member")
    base = await project(client, manager)
    response = await client.post(
        f"{base}/members",
        headers=manager,
        json={
            "email": member_user["email"],
            "role": "team_member",
        },
    )
    assert response.status_code == 201
    response = await client.post(
        f"{base}/sprints", headers=manager, json={"name": "Sprint"}
    )
    assert response.status_code == 201
    sprint_id = response.json()["id"]
    task = await create_task(
        client,
        member,
        base,
        title="  Trimmed title  ",
        story_points=0,
        sprint_id=sprint_id,
    )
    assert task["title"] == "Trimmed title"
    assert task["story_points"] == 0
    task_url = f"{base}/tasks/{task['id']}"
    response = await client.patch(
        f"{task_url}/assignee", headers=manager, json={"assignee_id": member_user["id"]}
    )
    assert response.status_code == 200
    assert response.json()["assignee_id"] == member_user["id"]
    response = await client.patch(
        f"{task_url}/assignee", headers=member, json={"assignee_id": None}
    )
    assert response.status_code == 403
    response = await client.patch(
        f"{task_url}/assignee", headers=manager, json={"assignee_id": None}
    )
    assert response.status_code == 200
    assert response.json()["assignee_id"] is None

    response = await client.patch(
        task_url, headers=member, json={"status": "DONE", "description": "Details"}
    )
    assert response.status_code == 200
    assert response.json()["completed_at"] is not None
    response = await client.patch(task_url, headers=member, json={"priority": "HIGH"})
    assert response.status_code == 200
    assert response.json()["description"] == "Details"
    assert response.json()["story_points"] == 0
    assert response.json()["completed_at"] is not None
    response = await client.patch(
        task_url,
        headers=member,
        json={"status": "TODO", "description": None, "story_points": None},
    )
    assert response.status_code == 200
    assert response.json()["completed_at"] is None
    assert response.json()["description"] is None
    assert response.json()["story_points"] is None

    response = await client.get(f"{task_url}/activity", headers=member)
    assert response.status_code == 200
    activity = response.json()
    assert any(
        entry["action"] == "ASSIGNED"
        and entry["changes"] == {"assignee_id": {"old": member_user["id"], "new": None}}
        for entry in activity
    )
    for entry in activity:
        assert entry["actor_name"] in {"manager", "member"}
    response = await client.patch(
        task_url, headers=member, json={"title": "Trimmed title"}
    )
    assert response.status_code == 200
    response = await client.get(f"{task_url}/activity", headers=member)
    assert len(response.json()) == len(activity)
    assert (await client.delete(task_url, headers=member)).status_code == 403
    assert (await client.delete(task_url, headers=manager)).status_code == 200
    assert (await client.get(task_url, headers=manager)).status_code == 404
    assert (await client.get(f"{base}/tasks", headers=member)).json() == []


async def test_invalid_task_input_cannot_change_persisted_data_or_activity(api_client):
    client, _ = api_client
    _, headers = await register(client, "owner")
    base = await project(client, headers)
    task = await create_task(client, headers, base, story_points=5)
    url = f"{base}/tasks/{task['id']}"
    invalid = [
        {"title": None},
        {"title": ""},
        {"title": "   "},
        {"title": "x" * 256},
        {"status": None},
        {"priority": None},
        {"story_points": -1},
        {"story_points": 32768},
        {"story_points": 1.5},
        {"story_points": True},
        {"assignee_id": 1},
        {"project_id": 999},
    ]
    for payload in invalid:
        response = await client.patch(url, headers=headers, json=payload)
        assert response.status_code == 422, (payload, response.text)
    for payload in ({"title": "   "}, {"story_points": -1}, {"story_points": 32768}):
        response = await client.post(
            f"{base}/tasks", headers=headers, json={"title": "Task", **payload}
        )
        assert response.status_code == 422
    assert (await client.get(url, headers=headers)).json() == task
    activity = (await client.get(f"{url}/activity", headers=headers)).json()
    assert len(activity) == 1 and activity[0]["action"] == "CREATED"
    response = await client.patch(url, headers=headers, json={"story_points": 32767})
    assert response.status_code == 200
    assert response.json()["story_points"] == 32767


async def test_unscheduled_sprint_filter_and_count_are_project_scoped(api_client):
    client, connection = api_client
    _, headers = await register(client, "owner")
    base = await project(client, headers)
    other_base = await project(client, headers, "Other project")
    today = (await connection.execute(text("SELECT CURRENT_DATE"))).scalar_one()
    cases = [
        ("active", today, today + timedelta(days=1)),
        ("completed", today - timedelta(days=3), today - timedelta(days=1)),
        ("upcoming", today + timedelta(days=1), today + timedelta(days=3)),
        ("unscheduled one", None, None),
        ("unscheduled two", None, None),
    ]
    for name, start, end in cases:
        response = await client.post(
            f"{base}/sprints",
            headers=headers,
            json={
                "name": name,
                "start_date": start.isoformat() if start else None,
                "end_date": end.isoformat() if end else None,
            },
        )
        assert response.status_code == 201, response.text
    assert (
        await client.post(
            f"{other_base}/sprints", headers=headers, json={"name": "Other unscheduled"}
        )
    ).status_code == 201
    for status in ("active", "completed", "upcoming", "unscheduled"):
        response = await client.get(
            f"{base}/sprints", headers=headers, params={"status": status}
        )
        assert response.status_code == 200
        data = response.json()
        assert data["total"] == (2 if status == "unscheduled" else 1)
        assert all(item["name"].startswith(status) for item in data["items"])
    response = await client.get(
        f"{base}/sprints",
        headers=headers,
        params={"status": "unscheduled", "limit": 1, "offset": 1},
    )
    assert response.json()["total"] == 2
    assert len(response.json()["items"]) == 1
    assert response.json()["items"][0]["start_date"] is None
    assert response.json()["items"][0]["end_date"] is None


async def test_project_isolation_and_invalid_assignees(api_client):
    client, _ = api_client
    _, owner = await register(client, "owner")
    outside_user, outsider = await register(client, "outsider")
    base = await project(client, owner)
    other_base = await project(client, owner, "Other project")
    task = await create_task(client, owner, base)
    task_url = f"{base}/tasks/{task['id']}"
    assert (await client.get(task_url, headers=outsider)).status_code == 403
    assert (
        await client.get(f"{other_base}/tasks/{task['id']}", headers=owner)
    ).status_code == 404
    assert (
        await client.patch(
            f"{other_base}/tasks/{task['id']}", headers=owner, json={"title": "Changed"}
        )
    ).status_code == 404
    response = await client.post(
        f"{other_base}/sprints", headers=owner, json={"name": "Other sprint"}
    )
    sprint_id = response.json()["id"]
    assert (
        await client.post(
            f"{base}/tasks",
            headers=owner,
            json={"title": "Invalid sprint", "sprint_id": sprint_id},
        )
    ).status_code == 400
    assert (
        await client.patch(
            f"{task_url}/sprint/", headers=owner, json={"sprint_id": sprint_id}
        )
    ).status_code == 404
    assert (
        await client.patch(
            f"{task_url}/assignee",
            headers=owner,
            json={"assignee_id": outside_user["id"]},
        )
    ).status_code == 400
    assert (await client.get(task_url, headers=owner)).json() == task


async def test_real_duplicate_constraints_return_conflicts_and_recover(api_client):
    client, _ = api_client
    _, headers = await register(client, "owner")
    base = await project(client, headers)
    response = await client.post(
        "/projects", headers=headers, json={"name": "Project", "description": ""}
    )
    assert response.status_code == 409, response.text
    other_base = await project(client, headers, "Other project")
    assert (
        await client.patch(other_base, headers=headers, json={"name": "Project"})
    ).status_code == 409
    response = await client.post(
        f"{base}/sprints", headers=headers, json={"name": "One"}
    )
    assert response.status_code == 201
    assert (
        await client.post(f"{base}/sprints", headers=headers, json={"name": "One"})
    ).status_code == 409
    response = await client.post(
        f"{base}/sprints", headers=headers, json={"name": "Two"}
    )
    assert response.status_code == 201
    sprint_url = f"{base}/sprints/{response.json()['id']}"
    assert (
        await client.patch(sprint_url, headers=headers, json={"name": "One"})
    ).status_code == 409
    assert (await client.get(sprint_url, headers=headers)).json()["name"] == "Two"
    assert (await client.get(base, headers=headers)).status_code == 200
