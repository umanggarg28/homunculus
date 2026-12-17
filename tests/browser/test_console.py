"""The web console in a real browser, against the real server.

Only the model is replaced, by the scripted stand-in. These tests need the
console to be built (`npm run build` in web/) and a Playwright browser, so they
run on their own: `uv run pytest -m browser`.
"""

import asyncio
import json
import re
from collections.abc import AsyncIterator, Iterator
from pathlib import Path
from typing import Any

import mcp_types as mcp
import pytest
from fastapi import FastAPI
from playwright.sync_api import Locator, Page, expect, sync_playwright
from scripted_model import ScriptedModel
from serve import CONSOLE, start_server

from homunculus.activity import Activity
from homunculus.approvals import Approvals
from homunculus.model import Message, ToolCall, Usage
from homunculus.server import create_app
from homunculus.tools import Tool
from homunculus.tools.files import file_tools

pytestmark = [
    pytest.mark.browser,
    pytest.mark.enable_socket,
    pytest.mark.skipif(not (CONSOLE / "index.html").is_file(), reason="console not built"),
]


@pytest.fixture
def workspace(tmp_path: Path) -> Path:
    folder = tmp_path / "workspace"
    folder.mkdir()
    return folder


def console_app(model: ScriptedModel, tools: list[Tool], tmp_path: Path) -> FastAPI:
    return create_app(
        model,
        tools,
        Activity(tmp_path),
        Approvals(tmp_path / "approvals.json"),
        console=CONSOLE,
    )


@pytest.fixture
def console_url(tmp_path: Path, workspace: Path) -> Iterator[str]:
    note = {"path": "priorities.md", "content": "1. Rest"}
    model = ScriptedModel(
        [
            [ToolCall(id="call_1", name="write", arguments=json.dumps(note))],
            ["Saved ", "**priorities.md**."],
        ]
    )
    yield from start_server(console_app(model, file_tools(workspace), tmp_path))


# The console is one screen: the conversation in the middle, and what needs approval
# and what the agent did beside it. The same words can show in more than one place
# (a reply is also in its activity row), so each check names where it looks.
def thread(page: Page) -> Locator:
    return page.get_by_role("main")


def side(page: Page) -> Locator:
    return page.get_by_role("complementary", name="Needs approval and activity")


def hold(button: Locator, ms: int = 900) -> None:
    """Press and hold, the way allowing a request works: a click alone does nothing."""
    button.hover()
    button.page.mouse.down()
    button.page.wait_for_timeout(ms)
    button.page.mouse.up()


def status(page: Page) -> Locator:
    """The status pill in the top bar, which says what the agent is doing now."""
    return page.locator("#status")


def test_the_opening_plays_on_the_first_visit_and_a_reload_skips_it(console_url: str) -> None:
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch()
        page = browser.new_page()
        page.goto(f"{console_url}/logbook")
        root = page.locator("html")
        expect(root).to_have_attribute("data-intro", "0")
        expect(root).to_have_attribute("data-intro", "done", timeout=8_000)
        expect(page.get_by_role("main").locator("textarea")).to_be_visible()

        page.reload(wait_until="domcontentloaded")

        assert root.get_attribute("data-intro") == "done"
        browser.close()


def test_sending_a_message_shows_the_tool_step_and_the_reply(
    page: Page, console_url: str, workspace: Path
) -> None:
    page.goto(f"{console_url}/chat")
    expect(page).to_have_url(f"{console_url}/chat")
    expect(status(page)).to_have_text("Ready")

    page.locator("textarea").fill("Save my priorities")
    page.locator("textarea").press("Enter")

    expect(thread(page).get_by_text("Saved priorities.md.")).to_be_visible()
    step = thread(page).get_by_role("button", name=re.compile(r"Wrote priorities\.md.*Action log"))
    expect(step).to_be_visible()
    expect(step).not_to_have_class(re.compile(r"is-bad"))
    expect(thread(page).locator(".work")).to_have_count(0)
    step.click()
    expect(page.get_by_role("dialog", name="Action log")).to_contain_text("priorities.md")
    page.keyboard.press("Escape")
    assert (workspace / "priorities.md").read_text() == "1. Rest"
    expect(status(page)).to_have_text("Ready")

    page.reload()

    expect(thread(page).get_by_text("Save my priorities")).to_be_visible()
    expect(thread(page).get_by_text("Saved priorities.md.")).to_be_visible()


@pytest.mark.parametrize("view", ["/chat", "/?view=logbook"])
def test_approving_a_request_runs_it_and_the_agent_carries_on(
    page: Page, tmp_path: Path, view: str
) -> None:
    sent: list[dict[str, object]] = []

    def send_email(arguments: dict[str, object]) -> str:
        sent.append(arguments)
        return "Sent."

    tool = Tool(
        mcp.Tool(name="send_email", description="Send an email.", input_schema={"type": "object"}),
        send_email,
    )
    email = ToolCall(id="call_1", name="send_email", arguments='{"to": "sam@example.com"}')
    model = ScriptedModel([[email], ["I have asked you first."], ["Sam is emailed."]])
    for url in start_server(console_app(model, [tool], tmp_path)):
        page.goto(url + view)
        page.locator("textarea").fill("Email Sam")
        page.locator("textarea").press("Enter")
        if view == "/?view=logbook":
            panel = page.locator("#ask-panel")
            expect(panel.locator(".ask-title")).to_contain_text("sam@example.com")
            expect(panel.locator(".ask-args")).to_be_hidden()
            panel.get_by_text("Details", exact=True).click()
            expect(panel.locator(".ask-args")).to_contain_text("sam@example.com")
            expect(page.locator(".lb-toggle")).to_have_attribute("aria-expanded", "false")
            expect(page.locator("#msg")).not_to_be_focused()
            allow = panel.get_by_role("button", name=re.compile("Hold to allow once"))
            allow.click()
            page.wait_for_timeout(500)
            assert not sent
            hold(allow)
            expect(page.locator(".lb-answer")).to_contain_text("Sam is emailed.", timeout=10000)
            assert sent == [{"to": "sam@example.com"}]
            page.get_by_role("button", name="Recent runs", exact=True).click()
            page.locator(".lb-jobs button").filter(has_text="Email Sam").last.click()
            expect(page.locator(".lb-events")).to_contain_text("Approval requested")
            expect(page.locator("#ask-panel")).to_have_count(0)
            continue
        expect(thread(page).get_by_text("I have asked you first.")).to_be_visible()
        held = thread(page).get_by_role("button", name=re.compile(r"^Step 1, Needs your approval"))
        expect(held).to_have_count(0)
        expect(status(page)).to_have_text("Needs approval")

        expect(side(page).get_by_text("sam@example.com").first).to_be_visible()
        allow = side(page).get_by_role("button", name=re.compile(r"Hold to allow once"))
        allow.click()
        page.wait_for_timeout(500)
        assert sent == [], "a click alone must not allow it"
        hold(allow)

        expect(side(page).get_by_text("Result: Sent.")).to_be_visible()
        assert sent == [{"to": "sam@example.com"}]
        expect(thread(page).get_by_text("Sam is emailed.")).to_be_visible()


def test_now_shows_the_work_and_holds_a_delete_until_it_is_allowed(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    (workspace / "launch.md").write_text("# Launch\nSaturday, if the portrait is cleared.\n")
    (workspace / "old-draft.md").write_text("An earlier draft.")
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path": "launch.md"}')],
            [ToolCall(id="b", name="delete", arguments='{"path": "old-draft.md"}')],
            ["Saturday works if the portrait is cleared."],
            ["Deleted old-draft.md."],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(url)
        page.locator("#msg-start").fill("Can we publish on Saturday?")
        page.locator("#msg-start").press("Enter")

        work = page.get_by_role("region", name="The work")
        expect(work.get_by_role("list", name="Actions")).to_contain_text("Read launch.md")
        ask = page.get_by_role("region", name="Needs your approval")
        expect(ask.get_by_role("heading")).to_have_text("Delete old-draft.md?")
        expect(page.get_by_role("status")).to_have_text("Needs approval")

        allow = ask.get_by_role("button", name=re.compile("Hold to allow once"))
        allow.click()
        page.wait_for_timeout(500)
        assert (workspace / "old-draft.md").exists(), "a click alone must not allow it"
        hold(allow)

        talk = page.get_by_role("region", name="Conversation")
        expect(talk.get_by_text("Deleted old-draft.md", exact=True)).to_be_visible(timeout=10000)
        expect(talk.get_by_text("Deleted old-draft.md.", exact=True)).to_be_visible()
        assert not (workspace / "old-draft.md").exists()

        page.reload()
        expect(talk).to_contain_text("Saturday works if the portrait is cleared.")
        actions = work.get_by_role("list", name="Actions").get_by_role("listitem")
        expect(actions).to_have_count(2)
        expect(actions.last).to_contain_text("Deleted old-draft.md")
        expect(page.get_by_role("list", name="Lines of launch.md")).to_contain_text("Saturday")


def test_a_piece_of_work_can_be_rated_and_the_rating_is_kept(page: Page, console_url: str) -> None:
    page.goto(f"{console_url}/chat")
    page.locator("textarea").fill("Save my priorities")
    page.locator("textarea").press("Enter")
    expect(thread(page).get_by_text("Saved priorities.md.")).to_be_visible()

    # A job opens into its steps, its reply and the rating.
    side(page).get_by_role("button", name="Save my priorities").click()
    expect(side(page).get_by_text("Wrote priorities.md", exact=True)).to_be_visible()
    page.get_by_role("button", name="not good work").click()
    page.get_by_placeholder("What could be better? (optional)").fill("Ask before saving")
    page.get_by_role("button", name="Save", exact=True).click()
    expect(page.get_by_text("“Ask before saving”")).to_be_visible()

    page.reload()

    side(page).get_by_role("button", name="Save my priorities").click()
    expect(page.get_by_text("“Ask before saving”")).to_be_visible()
    # A new rating starts with no reason, so the old one is not carried over.
    page.get_by_role("button", name="good work", exact=True).click()
    page.get_by_placeholder("What was good? (optional)").fill("Clear plan")
    page.get_by_role("button", name="Save", exact=True).click()
    expect(page.get_by_text("“Clear plan”")).to_be_visible()
    expect(page.get_by_text("“Ask before saving”")).to_have_count(0)


class PausingModel(ScriptedModel):
    """Replies in two halves with a pause between, long enough to reload the page."""

    def __init__(self, pause: float) -> None:
        super().__init__([])
        self.pause = pause

    async def stream(
        self, messages: list[Message], tools: list[dict[str, Any]]
    ) -> AsyncIterator[str | ToolCall | Usage]:
        yield "Working"
        await asyncio.sleep(self.pause)
        yield " on it."


def test_reloading_during_a_turn_still_shows_the_whole_reply(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    for url in start_server(console_app(PausingModel(3), file_tools(workspace), tmp_path)):
        page.goto(f"{url}/chat")
        page.locator("textarea").fill("Plan my week")
        page.locator("textarea").press("Enter")
        expect(thread(page).get_by_text("Working", exact=True)).to_be_visible()
        expect(status(page)).to_have_text("Thinking")

        page.reload()

        # A reload skips the opening and rejoins the turn where it is.
        expect(thread(page).get_by_text("Plan my week")).to_be_visible()
        expect(status(page)).to_have_text("Thinking")
        expect(thread(page).get_by_text("Working on it.")).to_be_visible(timeout=10_000)


def test_stop_ends_the_turn_on_the_server(page: Page, tmp_path: Path, workspace: Path) -> None:
    for url in start_server(console_app(PausingModel(30), file_tools(workspace), tmp_path)):
        page.goto(f"{url}/chat")
        page.locator("textarea").fill("Plan my week")
        page.locator("textarea").press("Enter")
        expect(thread(page).get_by_text("Working", exact=True)).to_be_visible()

        page.get_by_role("button", name="Stop").click()

        expect(thread(page).get_by_text("stopped by you")).to_be_visible()
        expect(status(page)).to_have_text("Stopped")
        side(page).get_by_role("button", name="Plan my week").click()
        expect(side(page).get_by_text("The turn was stopped by the operator.")).to_be_visible()


def test_console_loads_without_errors_in_the_browser_console(page: Page, console_url: str) -> None:
    errors: list[str] = []
    page.on(
        "console", lambda message: errors.append(message.text) if message.type == "error" else None
    )
    page.on("pageerror", lambda error: errors.append(str(error)))

    page.goto(f"{console_url}/chat")
    expect(status(page)).to_have_text("Ready")
    expect(side(page).get_by_role("heading", name="Activity")).to_be_visible()
    page.wait_for_timeout(500)

    assert errors == []


def test_activity_from_a_server_without_costs_still_shows(page: Page, console_url: str) -> None:
    # A job as a server from before costs were recorded describes it: no cost, no limit.
    job = {
        "job": "a" * 32,
        "span": "b" * 16,
        "started": "2026-11-20T09:00:00+00:00",
        "ended": "2026-11-20T09:00:05+00:00",
        "message": "Tidy my notes.",
        "notice": False,
        "steps": [],
        "reply": "Done.",
        "error": None,
        "feedback": None,
    }
    page.route("**/api/activity", lambda route: route.fulfill(json=[job]))
    errors: list[str] = []
    page.on("pageerror", lambda error: errors.append(str(error)))

    page.goto(f"{console_url}/chat")

    expect(side(page).get_by_role("button", name="Tidy my notes.")).to_be_visible()
    assert errors == []


def test_pause_and_wake_now_from_the_top_bar(page: Page, tmp_path: Path, workspace: Path) -> None:
    from homunculus.limits import Limits
    from homunculus.memory import Memory
    from homunculus.waker import Waker, WakerSettings

    memory = Memory.open(tmp_path / "memory")
    waker = Waker(tmp_path / "waker.json", WakerSettings(), Limits())
    model = ScriptedModel([["Nothing needs doing right now."]])
    app = create_app(
        model,
        [*file_tools(workspace, memory), *waker.tools()],
        Activity(tmp_path),
        Approvals(tmp_path / "approvals.json"),
        console=CONSOLE,
        memory=memory,
        waker=waker,
    )
    for url in start_server(app):
        page.goto(f"{url}/chat")
        bar = page.get_by_role("group", name="Work on its own")

        bar.get_by_role("button", name="Pause").click()
        expect(status(page)).to_have_text("Paused")
        expect(bar.get_by_role("button", name="Resume")).to_have_attribute("aria-pressed", "true")

        bar.get_by_role("button", name="Resume").click()
        bar.get_by_role("button", name="Wake now").click()

        job = side(page).get_by_role("button", name="Nothing needed doing")
        expect(job).to_be_visible(timeout=15_000)
        expect(side(page).get_by_text("On its own (Wake now)")).to_be_visible()


def test_workspace_example_is_local_and_can_be_scrubbed(page: Page, console_url: str) -> None:
    page.goto(f"{console_url}/chat")
    studio = page.get_by_role("region", name="Workspace")
    studio.get_by_role("button", name=re.compile("Play example")).click()
    studio.get_by_role("button", name=re.compile("Checkpoint 6")).click()
    expect(studio).to_have_attribute("data-station", "Terminal")
    studio.get_by_role("button", name="Expand").click()
    details = page.get_by_role("dialog")
    expect(details.get_by_text("Step 6 of 8")).to_be_visible()
    details.get_by_role("button", name="Next").click()
    expect(details.get_by_role("heading", name="Wrote progress.md")).to_be_visible()
    page.keyboard.press("Escape")
    studio.get_by_role("button", name=re.compile("Checkpoint 8")).click()
    report = studio.locator(".target").filter(has_text="progress.md")
    expect(report).to_have_count(1)
    expect(report).to_contain_text("2 steps")
    report.click()
    expect(studio.get_by_role("heading", name="Wrote progress.md")).to_be_visible()
    studio.get_by_role("button", name="Exit example").click()
    expect(studio).to_have_attribute("data-station", "Desk")
    assert page.request.get(f"{console_url}/api/activity").json() == []


def test_workspace_replay_does_not_repeat_the_job(page: Page, console_url: str) -> None:
    page.set_viewport_size({"width": 390, "height": 844})
    page.goto(f"{console_url}/chat")
    page.locator("#msg").fill("Save my priorities")
    page.locator("#msg").press("Enter")
    studio = page.get_by_role("region", name="Workspace")
    expect(studio).to_have_attribute("data-station", "Files")
    expect(thread(page).get_by_text("Saved priorities.md.")).to_be_visible()
    studio.get_by_role("button", name=re.compile("Add to draft")).click()
    expect(page.locator("#msg")).to_have_value('"priorities.md"')
    studio.get_by_role("button", name="New task").click()
    studio.locator(".fan button").filter(has_text="Recall").click()
    expect(page.locator("#msg")).to_have_value(re.compile('^"priorities.md" Look in memory'))
    studio.get_by_role("button", name="Back to work").click()
    page.reload()
    expect(studio).to_have_attribute("data-station", "Files")
    page.get_by_role("button", name="History").click()
    side(page).get_by_role("button", name="Save my priorities").click()
    side(page).get_by_role("button", name="Replay steps").click()
    expect(studio.get_by_role("heading", name="Job replay")).to_be_visible()
    expect(studio.get_by_role("heading", name="Wrote priorities.md")).to_be_visible()
    assert len(page.request.get(f"{console_url}/api/activity").json()) == 1


def test_suggestions_compose_a_draft_without_sending(page: Page, console_url: str) -> None:
    page.goto(f"{console_url}/chat")
    draft = page.locator("#msg")
    draft.fill("For my book.")
    page.locator(".fan button").filter(has_text="Explore").click()
    page.get_by_role("button", name=re.compile("More ideas")).click()
    page.locator(".fan button").filter(has_text="Outline").click()
    expect(draft).to_have_value(
        "For my book. Map my workspace and point out any unfinished work. "
        "Turn the findings into a short outline."
    )
    assert page.request.get(f"{console_url}/api/activity").json() == []


def test_drafting_from_a_checklist_and_a_chart(page: Page, tmp_path: Path, workspace: Path) -> None:
    notes = "# Launch\n- [x] Pick a date\n- [ ] Ask for permission"
    data = "Week,Readers\n01,30\n02,24\n03,40"
    (workspace / "plan.md").write_text(notes)
    (workspace / "data.csv").write_text(data)
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"plan.md"}')],
            [ToolCall(id="b", name="read", arguments='{"path":"data.csv"}')],
            ["Checked both files."],
            ["You're welcome."],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/chat")
        draft = page.locator("#msg")
        draft.fill("Check both files")
        draft.press("Enter")
        studio = page.get_by_role("region", name="Workspace")
        expect(thread(page).get_by_text("Checked both files.")).to_be_visible()
        studio.get_by_role("button", name=re.compile("Week 02, 24 Readers")).click()
        expect(studio.locator(".plot-title output")).to_have_text("−6")
        expect(draft).to_have_value('"data.csv": "Week 02, Readers 24"')
        studio.get_by_role("button", name="Source").click()
        expect(studio.locator(".sheet-body pre")).to_have_text(data)
        studio.get_by_role("button", name=re.compile("Checkpoint 1")).click()
        expect(studio.locator(".tally")).to_have_text("1/2")
        studio.get_by_role("button", name=re.compile("Ask for permission")).click()
        expect(draft).to_have_value(re.compile('.*"plan.md": "Ask for permission"$'))
        assert (workspace / "plan.md").read_text() == notes
        assert len(page.request.get(f"{url}/api/activity").json()) == 1
        draft.fill("Thanks")
        draft.press("Enter")
        expect(thread(page).get_by_text("You're welcome.")).to_be_visible()
        expect(studio.locator(".bars button")).to_have_count(3)


def test_focus_example_compares_sources_then_follows_live_work(
    page: Page, console_url: str, workspace: Path
) -> None:
    page.goto(f"{console_url}/?view=focus&demo=1")
    sheet = page.locator(".focal-sheet")
    expect(sheet.locator("mark")).to_contain_text("The portrait needs approval")
    page.get_by_role("button", name="Compare side by side").click()
    expect(page.locator(".comp-sheet")).to_contain_text("permission pending")
    page.get_by_role("button", name="Close comparison").click()
    page.keyboard.press("ArrowRight")
    expect(sheet).to_contain_text("Saturday handoff")
    assert page.request.get(f"{console_url}/api/activity").json() == []
    assert not (workspace / "handoff.md").exists()
    page.get_by_text("Exit example").click()
    draft = page.locator("#msg")
    draft.fill("Save my priorities")
    draft.press("Enter")
    expect(sheet).to_contain_text("1. Rest")
    expect(page.locator(".finding")).to_contain_text("Saved")
    expect(sheet.locator("mark")).to_have_count(0)
    page.get_by_role("button", name="Inspect", exact=False).first.click()
    expect(page.get_by_role("dialog")).to_contain_text("Wrote priorities.md.")
    assert len(page.request.get(f"{console_url}/api/activity").json()) == 1


def test_logbook_links_source_text_and_keeps_the_recorded_version(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    quote = "The portrait needs approval before publication."
    (workspace / "launch.md").write_text("# Launch\n" + quote)
    (workspace / "interview.md").write_text("# Latha\nA day in the garden.")
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"launch.md"}')],
            [ToolCall(id="b", name="read", arguments='{"path":"interview.md"}')],
            ["Latha works in the garden. " + quote],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/?view=logbook")
        draft = page.locator("#msg")
        draft.fill("Check launch.md and interview.md.")
        draft.press("Enter")
        expect(page.locator(".lb-answer")).to_contain_text(quote)
        expect(page.locator(".lb-file mark")).to_have_text(quote)
        expect(page.locator(".lb-trace")).to_be_visible()
        (workspace / "launch.md").write_text("# Launch\nNewer version.")
        page.locator(".lb-documents").get_by_role("button", name=re.compile("interview.md")).click()
        expect(page.locator(".lb-file")).to_contain_text("A day in the garden")
        expect(page.locator(".lb-trace")).to_have_count(0)
        page.get_by_role("button", name="View matching line 2 in launch.md").click()
        expect(page.locator(".lb-file mark")).to_have_text(quote)
        page.get_by_role("button", name="Quote line", exact=True).click()
        expect(draft).to_have_value(f'"launch.md" L2: "{quote}"')
        page.get_by_role("button", name="Remove reference").click()
        expect(draft).to_have_value("")
        page.get_by_role("button", name="Compare", exact=True).click()
        expect(page.get_by_role("dialog")).to_contain_text("A day in the garden")
        expect(page.get_by_role("dialog")).to_contain_text(quote)
        dialog = page.get_by_role("dialog")
        dialog.get_by_role("button", name="Quote line").click()
        expect(dialog.locator(".lb-selected-quote")).to_contain_text(quote)
        dialog.get_by_role("button", name="Selected ✓").click()
        expect(dialog.locator(".lb-selected-quote")).to_have_count(0)
        expect(dialog.get_by_role("button", name="Add to draft")).to_be_disabled()
        dialog.get_by_role("button", name="Quote line").click()
        dialog.get_by_role("button", name="Select file").click()
        dialog.get_by_role("button", name="Add 2 to draft").click()
        expect(draft).to_have_value(f'"launch.md" L2: "{quote}"\n"interview.md"')
        page.get_by_role("button", name="Remove reference").click()
        expect(draft).to_have_value("")
        page.get_by_role("button", name="2 actions", exact=True).click()
        page.get_by_role("button", name="Log", exact=True).click()
        expect(page.locator(".lb-events pre").first).to_contain_text(quote)
        page.get_by_role("button", name="Library", exact=True).click()
        search = page.get_by_role("dialog").get_by_role("textbox")
        search.fill("nonexistent")
        expect(page.get_by_role("dialog")).to_contain_text("No matching runs or files.")
        search.fill("interview")
        search.press("ArrowDown")
        item = page.get_by_role("dialog").get_by_role("button", name="interview.md", exact=True)
        expect(item).to_be_focused()
        item.press("Enter")
        expect(page.get_by_role("button", name="Close inspector")).to_be_visible()
        page.keyboard.press("Escape")
        page.get_by_role("button", name="+ Add to draft").click()
        expect(draft).to_have_value('"interview.md"')
        assert len(page.request.get(f"{url}/api/activity").json()) == 1


def test_logbook_data_selection_survives_expansion(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    (workspace / "readers.csv").write_text("Week,Readers\n01,80\n02,78\n03,121")
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"readers.csv"}')],
            ["Read the data. Week 02 lost two readers."],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/?view=logbook")
        draft = page.locator("#msg")
        draft.fill("Read readers.csv.")
        draft.press("Enter")
        expect(page.locator(".lb-answer")).to_contain_text("Read the data.")
        expect(page.locator(".lb-data tr[data-selected=true]")).to_contain_text("78")
        expect(page.locator(".lb-trace")).to_be_visible()
        page.get_by_role("button", name="Select Week 01, Readers 80").click()
        expect(page.locator(".lb-trace")).to_have_count(0)
        expect(draft).to_have_value("")
        page.get_by_role("button", name="Quote row", exact=True).click()
        expect(draft).to_have_value('"readers.csv": "Week 01, Readers 80"')
        page.get_by_role("button", name="Expand result").click()
        page.locator(".bars button").last.hover()
        expect(page.locator(".bars [aria-pressed=true]")).to_have_text("01")
        expect(draft).to_have_value('"readers.csv": "Week 01, Readers 80"')
        page.keyboard.press("Escape")
        expect(page.locator(".lb-data tr[data-selected=true]")).to_contain_text("80")
        page.get_by_role("button", name="View matching Week 02 in readers.csv").click()
        expect(page.locator(".lb-data tr[data-selected=true]")).to_contain_text("78")
        assert len(page.request.get(f"{url}/api/activity").json()) == 1


def test_logbook_summary_tracks_changes_and_failures(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    (workspace / "launch.md").write_text("# Issue one\nConfirm portrait rights.")
    (workspace / "interview.md").write_text(
        "# Interview\nLatha still needs to approve the portrait."
    )
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"launch.md"}')],
            [ToolCall(id="b", name="read", arguments='{"path":"interview.md"}')],
            [ToolCall(id="c", name="read", arguments='{"path":"release.md"}')],
            [
                ToolCall(
                    id="d",
                    name="write",
                    arguments='{"path":"handoff.md","content":"# Handoff\\n- [ ] Confirm rights"}',
                )
            ],
            ["I saved the handoff. I couldn’t find the release form."],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/?view=logbook")
        draft = page.locator("#msg")
        draft.fill("Review the launch notes, interview and release form. Save a handoff.")
        draft.press("Enter")
        summary = page.locator(".lb-overview")
        issue = summary.get_by_role("button", name=re.compile("Failed to read release.md"))
        expect(issue).to_be_visible()
        expect(summary.get_by_role("group").get_by_role("button")).to_have_count(4)
        expect(page.locator(".lb-file")).to_contain_text("Confirm rights")
        issue.click()
        expect(page.locator(".lb-workhead")).to_contain_text("Action failed")
        expect(page.locator(".lb-file")).to_contain_text("release.md")
        assert (workspace / "handoff.md").read_text() == "# Handoff\n- [ ] Confirm rights"


def test_logbook_repeated_answer_does_not_borrow_older_sources(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    answer = "Permission to publish the portrait is still outstanding."
    (workspace / "launch.md").write_text(answer)
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"launch.md"}')],
            [answer],
            [answer],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/?view=logbook")
        draft = page.locator("#msg")
        draft.fill("Read launch.md and tell me about the portrait.")
        draft.press("Enter")
        expect(page.locator(".lb-file mark")).to_contain_text(answer)
        draft.fill("Map my workspace.")
        draft.press("Enter")
        warning = page.locator(".lb-repeat")
        expect(warning).to_contain_text("No tools were used for this request.")
        expect(page.locator(".lb-file mark")).to_have_count(0)
        expect(page.locator(".lb-shelf")).to_contain_text("launch.md")
        warning.get_by_role("button", name="Draft workspace check").click()
        expect(draft).to_have_value(re.compile(r"List the files.*Map my workspace\.", re.S))
        assert "launch.md" not in draft.input_value()
        warning.get_by_role("button", name=re.compile("View ")).click()
        expect(page.locator(".lb-file mark")).to_contain_text(answer)
        expect(page).to_have_url(re.compile(r"run="))
        page.reload()
        expect(page.locator(".lb-file mark")).to_contain_text(answer)
        page.goto(f"{url}/?view=history")
        page.get_by_role("searchbox", name="Search history").fill("Map my workspace")
        expect(page.locator(".activity-tape button")).to_have_count(1)
        page.get_by_role("link", name=re.compile("View matching reply")).click()
        expect(page.locator(".lb-file mark")).to_contain_text(answer)
        assert len(page.request.get(f"{url}/api/activity").json()) == 2


def test_visualizations_preview_is_local_and_a_draft_survives_navigation(
    page: Page, console_url: str
) -> None:
    page.goto(f"{console_url}/logbook?sample=itinerary")
    draft = page.locator("#msg")
    points = page.get_by_role("group", name="Recorded coordinates")
    expect(points.get_by_role("button")).to_have_count(5)
    points.get_by_role("button", name="Locate Chennai").click()
    controls = page.locator(".viz-controls")
    for view in ("Schedule", "Chart", "Table"):
        controls.get_by_role("button", name=view).click()
        expect(page.locator(".viz-readout")).to_contain_text("Chennai")
    expect(page.locator(".viz-data tr[data-picked=true]")).to_contain_text("Flight")
    selected = page.get_by_role("button", name="Select Chennai")
    expect(selected).to_have_attribute("aria-pressed", "true")
    cost = page.get_by_role("textbox", name="Chennai cost")
    cost.fill("")
    expect(page.get_by_role("button", name="Send to Homunculus")).to_be_disabled()
    cost.fill("2340")
    expect(page.locator(".viz-readout")).to_contain_text("8,240 INR")
    page.get_by_role("textbox", name="Chennai activity").fill("Flight, evening")
    page.get_by_role("button", name="Source", exact=True).click()
    assert '"Flight, evening"' in draft.input_value()
    edited = draft.input_value().replace("2340", "2350")
    draft.fill(edited)
    expect(page.locator(".viz-readout")).to_contain_text("2,350 INR")
    nav = page.get_by_role("navigation", name="Main")
    nav.get_by_role("link", name="Memory").click()
    page.go_back()
    expect(cost).to_have_value("2350")
    expect(page.locator(".viz-readout")).to_contain_text("8,250 INR")
    page.get_by_role("button", name="Source", exact=True).click()
    expect(draft).to_have_value(edited)
    assert page.request.get(f"{console_url}/api/activity").json() == []


def test_visualizations_link_a_reply_back_to_the_submitted_table(
    page: Page, tmp_path: Path
) -> None:
    model = ScriptedModel([["Chennai costs INR 2,450."]])
    for url in start_server(console_app(model, [], tmp_path)):
        page.goto(f"{url}/?view=logbook&sample=itinerary")
        page.get_by_role("textbox", name="Chennai cost").fill("2450")
        question = "How much will I spend in Chennai?"
        page.get_by_role("textbox", name="Ask Homunculus").fill(question)
        page.get_by_role("button", name="Send to Homunculus").click()
        expect(page.locator(".lb-question h1")).to_have_text(question)
        expect(page.locator(".lb-workhead")).to_contain_text("From your request")
        expect(page.locator(".viz-readout")).to_contain_text("Chennai")
        expect(page.locator(".viz-readout")).to_contain_text("2,450 INR")
        page.get_by_role("button", name="Locate Kochi").click()
        expect(page.locator(".viz-readout")).to_contain_text("Kochi")
        page.get_by_role("button", name="View matching Chennai in your request").click()
        expect(page.locator(".viz-readout")).to_contain_text("Chennai")
        page.get_by_role("button", name="View row 5 in your table").click()
        expect(page.locator(".viz-data tr[data-picked=true]")).to_contain_text("2450")
        expect(page.locator(".lb-unused")).to_contain_text("Matches row 5 in your table")
        expect(page.locator(".lb-unused button")).to_have_count(0)
        expect(page.locator(".lb-trace")).to_be_visible()
        page.get_by_role("button", name="Full request").click()
        expect(page.locator(".lb-question")).to_contain_text("2450,INR")
        expect(page.locator(".lb-when")).to_contain_text("No tools used")
        page.reload()
        expect(page.locator(".viz-readout")).to_contain_text("2,450 INR")
        assert len(page.request.get(f"{url}/api/activity").json()) == 1


def test_visualizations_follow_the_recorded_file_and_quote_the_selected_stop(
    page: Page, tmp_path: Path, workspace: Path
) -> None:
    (workspace / "trip.csv").write_text(
        "Day,City,Latitude,Longitude,Cost,Currency\n"
        "Mon,Bengaluru,12.97,77.59,1600,INR\nTue,Chennai,13.08,80.27,2300,INR"
    )
    model = ScriptedModel(
        [
            [ToolCall(id="a", name="read", arguments='{"path":"trip.csv"}')],
            ["Chennai costs INR 2,300."],
        ]
    )
    for url in start_server(console_app(model, file_tools(workspace), tmp_path)):
        page.goto(f"{url}/logbook")
        draft = page.locator("#msg")
        draft.fill("Read trip.csv. Which city costs more?")
        draft.press("Enter")
        match = page.get_by_role("button", name="View matching Chennai in trip.csv")
        expect(match).to_be_visible()
        selected = page.locator(".lb-data tr[data-selected=true]")
        expect(selected).to_contain_text("Chennai")
        page.get_by_role("button", name="Locate Bengaluru").click()
        expect(selected).to_contain_text("Bengaluru")
        page.get_by_role("button", name="Quote row", exact=True).click()
        expect(draft).to_have_value(re.compile(r"Bengaluru.*1600"))
        match.click()
        expect(selected).to_contain_text("Chennai")
        expect(draft).to_have_value(re.compile(r"Bengaluru.*1600"))
        assert len(page.request.get(f"{url}/api/activity").json()) == 1


def test_visualizations_use_the_fields_present_in_the_draft(page: Page, console_url: str) -> None:
    page.goto(f"{console_url}/logbook")
    draft = page.locator("#msg")
    draft.fill(
        '[{"agent":"Lee","task":"Review","amount":-35},{"agent":"Sam","task":"Check","amount":7}]'
    )
    expect(page.locator(".viz-lane")).to_have_count(2)
    page.locator(".viz-controls").get_by_role("button", name="Chart").click()
    expect(page.locator(".viz-bar [data-negative=true]")).to_have_count(1)
    draft.fill("|Day|Event|Latitude|Longitude|\n|---|---|---|---|\n|Mon|Talk|120|24|")
    expect(page.locator(".viz-stop")).to_contain_text("Talk")
    expect(page.locator(".viz-map")).to_have_count(0)
    draft.fill("Draft a reply.")
    expect(page.locator(".viz-data")).to_have_count(0)
    assert page.request.get(f"{console_url}/api/activity").json() == []


def test_visualizations_combine_sources_agents_and_code_without_replaying_tools(
    page: Page, console_url: str
) -> None:
    def step(name: str, result: str, **args: str) -> dict[str, Any]:
        return {
            "name": name,
            "arguments": json.dumps(args),
            "answer": "act",
            "outcome": "ok",
            "result": result,
            "time": "2026-12-15T08:01:00Z",
            "request": None,
        }

    job = {
        "job": "a" * 32,
        "span": "0" * 16,
        "started": "2026-12-15T08:00:00Z",
        "ended": "2026-12-15T08:01:23Z",
        "message": "Check the report.",
        "notice": False,
        "reply": "Reviewed.",
        "error": None,
        "feedback": None,
        "steps": [
            step(
                "web_search",
                "1. Records\n  https://city.example/\n2. Plants\n  https://garden.example/",
                query="park",
            ),
            step(
                "web_fetch",
                "Read https://city.example/ (300 bytes, text/html).\n\nThe park opened in 1870.",
                url="https://city.example/",
            ),
            step("delegate", "Checked notes", agent_id="Lee", task="Review notes"),
            step("delegate", "Reviewed report", agent_id="Sam", task="Check report"),
            step("read", "1\tconst year = 1870;", path="report.ts"),
            step("shell", "8 passed in 0.6s\n[exit code 0]", command="npm test"),
            step("custom_tool", "Recorded custom output"),
        ],
    }
    page.route("**/api/activity", lambda route: route.fulfill(json=[job]))
    page.goto(f"{console_url}/logbook")
    views = page.locator(".viz-switch")
    expect(page.locator(".viz-actions button")).to_have_count(7)
    views.get_by_role("button", name="Sources").click()
    expect(page.locator(".viz-site")).to_have_count(2)
    expect(page.locator(".viz-network")).to_contain_text("Not opened")
    page.get_by_role("button", name="Search · park").click()
    expect(page.locator(".lb-file")).to_contain_text("Records")
    page.locator(".viz-site").first.click()
    expect(page.locator(".web-excerpt")).to_have_text("The park opened in 1870.")
    page.locator(".lb-file").get_by_role("button", name="Source").click()
    expect(page.locator(".lb-file")).to_contain_text("300 bytes, text/html")
    views.get_by_role("button", name="Agents").click()
    expect(page.locator(".viz-track")).to_have_count(2)
    page.locator(".viz-track button").first.click()
    expect(page.locator(".lb-file")).to_contain_text("Checked notes")
    views.get_by_role("button", name="Project").click()
    page.locator(".viz-track button").last.click()
    expect(page.locator(".viz-event")).to_contain_text("8 passed")
    views.get_by_role("button", name="Actions").click()
    page.locator(".viz-actions button").last.click()
    expect(page.locator(".lb-file")).to_contain_text("Recorded custom output")
    assert page.request.get(f"{console_url}/api/activity").json() == []


def test_the_theme_follows_the_system_until_one_is_chosen(page: Page, console_url: str) -> None:
    page.emulate_media(color_scheme="light")
    page.goto(console_url)
    root = page.locator("html")
    expect(root).to_have_css("color-scheme", "light")
    page.emulate_media(color_scheme="dark")
    expect(root).to_have_css("color-scheme", "dark")
    draft = page.locator("#msg-start")
    draft.fill("Keep this draft")
    page.get_by_role("button", name="Switch to light theme").click()
    expect(root).to_have_css("color-scheme", "light")
    expect(draft).to_have_value("Keep this draft")
    page.emulate_media(color_scheme="dark")
    page.goto(f"{console_url}/?view=focus&demo=1")
    expect(root).to_have_css("color-scheme", "light")
    page.get_by_role("button", name="Switch to dark theme").click()
    page.goto(f"{console_url}/chat")
    expect(root).to_have_css("color-scheme", "dark")
    expect(page.get_by_role("button", name="Switch to light theme")).to_be_visible()
    assert page.request.get(f"{console_url}/api/activity").json() == []
