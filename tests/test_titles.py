from scripted_model import ScriptedModel

from homunculus.model import Usage
from homunculus.titles import title_for


async def test_the_title_is_written_from_the_request_with_no_tools_on_offer() -> None:
    model = ScriptedModel([["Saturday launch check", Usage(input_tokens=60, output_tokens=5)]])

    title = await title_for(model, "Can we publish on Saturday? Check the launch files.")

    assert title == "Saturday launch check"
    [messages] = model.received
    assert messages[-1] == {
        "role": "user",
        "content": "Can we publish on Saturday? Check the launch files.",
    }
    assert model.offered_tools == [[]]


async def test_quotes_a_full_stop_and_any_later_lines_are_dropped() -> None:
    model = ScriptedModel([['"Saturday launch ', 'check."\n\nThis title names the task.']])

    assert await title_for(model, "Can we publish on Saturday?") == "Saturday launch check"


async def test_a_long_answer_is_cut_at_a_word() -> None:
    long = "A title that keeps going well past the length that fits in the run header"
    model = ScriptedModel([[long]])

    title = await title_for(model, "Anything")

    assert title is not None and len(title) <= 60
    assert long.startswith(title) and long[len(title)] == " "


async def test_an_empty_answer_gives_no_title() -> None:
    model = ScriptedModel([[" \n "]])

    assert await title_for(model, "Anything") is None
