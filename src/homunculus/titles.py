"""A short title for a turn, written by the model from the operator's request.

The console shows it over the turn's work, and History lists turns by it. It is one
small call, made as the turn starts and alongside its work, so it adds no wait. The
request alone is enough to name the task, and nothing the agent finds out is needed.
"""

from homunculus.model import Message, Model

INSTRUCTION = (
    "Write a title for the request in the next message. "
    "Use at most eight words, in sentence case. "
    "Name what is being asked for. "
    "Reply with the title alone, with no quotes and no full stop."
)
# Long enough for eight words; longer ones would wrap in the run header.
MAX_LENGTH = 60
# What a model may wrap a title in, despite being asked not to.
WRAPPING = " \t\"'“”‘’*_#`"


async def title_for(model: Model, request: str) -> str | None:
    """The title for `request`, or None if the model gave nothing usable. A failed call
    raises, so the caller can record why there is no title."""
    messages: list[Message] = [
        {"role": "system", "content": INSTRUCTION},
        {"role": "user", "content": request},
    ]
    parts = [item async for item in model.stream(messages, []) if isinstance(item, str)]
    return clean("".join(parts))


def clean(text: str) -> str | None:
    """The first line of `text`, without wrapping or a closing full stop, cut at a word
    if it is too long."""
    line = next((line for line in text.splitlines() if line.strip()), "")
    line = line.strip(WRAPPING).rstrip(".").strip(WRAPPING)
    if len(line) > MAX_LENGTH:
        line = line[: MAX_LENGTH + 1].rsplit(" ", 1)[0]
    return line or None
