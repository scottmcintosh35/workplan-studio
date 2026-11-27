"""Acceptance check for a NEW disposable local-accounts database. Refuses enrolled sites."""
import argparse
import http.cookiejar
import json
import re
import secrets
from html.parser import HTMLParser
from urllib import error, parse, request


class Inputs(HTMLParser):
    def __init__(self):
        super().__init__()
        self.values = {}

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == "input" and a.get("name"):
            self.values[a["name"]] = a.get("value", "")


def run(port):
    base = f"http://127.0.0.1:{port}"

    def browser():
        return request.build_opener(request.HTTPCookieProcessor(http.cookiejar.CookieJar()))

    def send(client, path, data=None, status=200, headers=None):
        req = request.Request(base + path, data=None if data is None else parse.urlencode(data).encode(), headers=headers or {})
        try:
            response = client.open(req, timeout=30)
        except error.HTTPError as exc:
            response = exc
        with response:
            assert response.status == status, (path, response.status, status)
            return response.read().decode()

    def post(client, path, fields, status=200):
        inputs = Inputs()
        inputs.feed(send(client, path))
        data = {k: v for k, v in inputs.values.items() if k in ("id", "revision", "__RequestVerificationToken")}
        return send(client, path, data | fields, status)

    admin, viewer = browser(), browser()
    assert "Create administrator account" in send(admin, "/setup"), "Fresh disposable database required"
    password, temp, reset, final = [secrets.token_urlsafe(24) for _ in range(4)]
    post(admin, "/setup", dict(username="fixtureadmin", full="Fixture Admin", email="admin@example.test", password=password, confirm=password))
    send(admin, "/setup", status=404)
    post(admin, "/login", dict(username="fixtureadmin", password="wrong"), 401)
    post(admin, "/login", dict(username="fixtureadmin", password=password))
    assert json.loads(send(admin, "/account-identity.aspx"))["role"] == "Administrator"

    values = dict(username="fixtureviewer", full="Fixture Viewer", email="viewer@example.test", role="Viewer", enabled="on")
    post(admin, "/admin/users?new=1", values | dict(action="create", password=temp))
    listing = send(admin, "/admin/users")
    edit = "/admin/users?id=" + re.search(r"fixtureviewer</th>.*?href='\?id=([0-9a-f-]+)'", listing, re.S)[1]
    post(admin, edit, values | {"action":"save", "perm.planner.access":"deny", "password":reset, "force":"on"})
    post(viewer, "/login", dict(username="fixtureviewer", password=temp), 401)
    assert "Change my password" in post(viewer, "/login", dict(username="fixtureviewer", password=reset))
    post(viewer, "/password", dict(old=reset, password=final, confirm=final))
    post(viewer, "/login", dict(username="fixtureviewer", password=final))
    send(viewer, "/admin/settings", status=403)
    send(viewer, "/planner.aspx?op=settings", status=403)

    post(admin, "/admin/settings", dict(label="Facilities & Planning", subtitle="Operations"))
    for client, path in [(browser(),"/login"), (admin,"/"), (admin,"/admin/users")]:
        html = send(client, path)
        assert "Facilities &amp; Planning" in html and "Facilities &amp; Planning" in re.search(r"<title>(.*?)</title>",html)[1]
    audit = send(admin, "/admin/audit")
    for event in ["administrator-created","user-created","password-reset","appearance-updated","login-failed"]:
        assert event in audit, event
    legend = "/legend.aspx?surface=gantt"
    assert json.loads(send(admin, legend)) == []
    assert "fixture" in json.loads(send(admin, legend, dict(project="fixture",action="hide"),headers={"X-Meridian":"legend"}))
    assert json.loads(send(viewer, legend)) == []
    assert json.loads(send(admin, "/legend.aspx?surface=calendar")) == []
    assert "fixture" not in json.loads(send(admin, legend, dict(project="fixture",action="show"),headers={"X-Meridian":"legend"}))
    print("Passed enrollment, login, permissions, reset/change password, audit, branding, and account-specific legends.")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--fresh-disposable-port", type=int, required=True)
    run(cli.parse_args().fresh_disposable_port)
