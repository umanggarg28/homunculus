# Homunculus

An always-on personal agent that works toward your goals in its own sandbox and asks before anything leaves it.

> **Status:** early build. In place: the web console, one screen with the conversation, what needs approval and what the agent did, replies streamed word by word from turns that keep running on the server when the page is closed or reloaded, file tools in the agent's own workspace with each call checked by the gate, approvals for actions that need your consent, fixed instructions that tell the agent to ask when a request is missing something only you can supply, and a memory: a wiki of plain markdown files in a private git repository, where every fact names its source, which you read, correct and confirm on the console's Memory screen. The plan and its progress are tracked in the [spec](https://github.com/umanggarg28/homunculus/issues/2) and its tickets.

## How it works

```mermaid
flowchart LR
  You -->|POST /api/chat| server
  server --> loop
  loop -->|conversation| model
  model -->|streamed reply or tool call| loop
  loop -->|every tool call| gate
  gate -->|allowed| tools["file tools"]
  gate -->|allowed| shell
  shell -->|docker exec| sandbox
  sandbox -->|only the registries| proxy["Squid proxy"]
  tools -->|result| loop
  shell -->|output| loop
  loop -->|every step| activity["activity log"]
  loop -->|chunks| server
  server -->|server-sent events| You
  model <-->|HTTPS| OpenRouter
```

| Module | Job |
|---|---|
| `server` | HTTP API. Turns the reply into a stream of server-sent events. |
| `loop` | Asks the model, runs the tools it asks for, repeats until it answers in words. |
| `model` | One streaming call to the model through OpenRouter. |
| `gate` | Decides for every tool call whether it may run, from what the tool says it does. Reading acts, deleting and anything outward waits for your approval, and anything it cannot read is refused. |
| `approvals` | Actions waiting for you. You approve, decline, or mark a hand-off done, and the agent is told. |
| `sandbox` | A locked-down Docker container where commands run. Its only way out is a proxy that allows the package registries, opens each tunnel to check that only package pages are read, and logs every request. |
| `tools` | `read`, `write`, `edit`, `list`, `search`, `delete` and `rename`, inside the agent's workspace, or in its memory for paths that start with `memory/`, and `shell`, which runs commands in the sandbox. Each is described as an MCP tool. |
| `memory` | What the agent knows about you, as a wiki of markdown files in a local git repository: raw sources it never changes, pages it writes, a short profile, your goals and a schema. Every write is checked first (title and summary, a source for every fact, links that lead somewhere), then indexed, logged and committed. Your own edits are kept as yours, and a page you edited is never rewritten whole. Profile, goals and index are in every prompt, each within a size cap. The server lets the console list, read and save pages; a save from the console is your own edit, and is refused if the page changed since you opened it. |
| `activity` | An append-only record of every step as OpenTelemetry traces, plus log events for each turn's start, your decisions and your ratings, written by code, out of reach of every tool. Any OpenTelemetry tool can read both files. The console's Activity column shows one job per message, and you can rate each one. |

The full design, including the modules still to come, is in [ARCHITECTURE.md](ARCHITECTURE.md). What is protected, where data can leave, and the accepted risk are in [SECURITY.md](SECURITY.md). [LEARN.md](LEARN.md) teaches the code one module at a time.

## Privacy

Every model request asks OpenRouter to route only to providers that keep no copy of the request and do not train on it (`provider: {"zdr": true, "data_collection": "deny"}`). It is fixed in code with no setting to turn it off, and a test fails if it is ever missing.

The server listens on `127.0.0.1` only, so nothing else on your network can reach it.

The agent's files live in a data directory outside this repository, in the operating system's standard place for application data: `~/Library/Application Support/homunculus` on macOS and `~/.local/share/homunculus` on Linux. Set `HOMUNCULUS_HOME` to use another folder. Its tools can only touch the `workspace` and `memory` folders inside it: any path that leads outside, including through `..` or a symbolic link, is refused. `memory` is a local git repository that is never pushed, and the sandbox cannot see it.

## Quick start

Requires [uv](https://docs.astral.sh/uv/), an [OpenRouter](https://openrouter.ai) API key, and [Docker](https://www.docker.com/products/docker-desktop/) running for the agent's sandbox. Without Docker the agent starts with no `shell` tool. The first start builds the sandbox's and the proxy's images, about 1.2 GB, which takes a few minutes; later starts reuse them.

```bash
uv sync
export OPENROUTER_API_KEY=sk-or-...
export BRAVE_API_KEY=...   # optional: web search, from https://brave.com/search/api/
uv run homunculus
```

Without `BRAVE_API_KEY` the agent has no search tool, and it can still read a web page you give it.

**Manual check against the real model.** In a second terminal, send a message:

```bash
curl -N -X POST http://127.0.0.1:8765/api/chat \
  -H 'content-type: application/json' \
  -d '{"message": "Hello"}'
```

The check passes when the reply arrives as a series of `delta` events and ends with `done`. Along the way come a `usage` event after each model call, with its tokens and cost, and a `title` for the turn whenever it is ready. For example:

```
event: delta
data: {"text": "Hello"}

event: delta
data: {"text": "! How can I help?"}

event: usage
data: {"input_tokens": 2010, "output_tokens": 50, "cached_input_tokens": 0, "cost_usd": 0.00016074}

event: title
data: {"text": "Greeting"}

event: done
data: {}
```

If the request fails, the stream ends with an `error` event that says why, for example `Model request failed (401): ...` for a wrong key.

To see a tool in use, send `"Save a note called tea.md that says I like green tea."`. The file appears in the data directory's `workspace/` folder, and the step is recorded in its `traces.jsonl`. On macOS, `open ~/Library/Application\ Support/homunculus` shows them in Finder.

## Working on its own

Every hour the agent wakes by itself, reads your goals and its own to-do notes (`memory/todo.md`), and does the next useful piece of work in its workspace, keeping the notes current so the next wake-up can carry on. It can also set its own wake-ups with `wake_at` ("tomorrow at 09:00, to draft scene 1") and cancel them, at most 10 waiting and at most 7 days ahead. If nothing is worth doing, it says so and does nothing; Activity shows that as one quiet line.

On its own it writes new files and changes only files it made on its own; changing any other file that already exists, such as your own work, waits for your approval on Now. When the next step needs your decision, it puts the question at the top of `todo.md` and stops work toward that goal until you answer.

What it does on its own is in Activity, marked "On its own" with why it woke; it never appears in your chat. Each wake-up starts fresh, from the goals and notes, never from your conversation. Everything outward still waits for your approval, and every job has the limits below.

- **Pause** in the top bar stops work on its own, including a job already running, at its next step, until you press Resume. It survives a restart.
- **Wake now** starts a wake-up straight away.
- **Your message comes first.** If you write while it is working on its own, that job stops at its next step and your message is answered.
- At most 24 wake-ups a day (`wakeups_per_day` in `limits.toml`). A timer slot that falls while you are chatting is skipped, not queued, and after the Mac sleeps it wakes once, not once per missed hour.

The timer's interval and the time zone are in `waker.toml` in the data directory.

## Looking things up on the web

`web_search` searches the web through the [Brave Search API](https://brave.com/search/api/), which keeps its own index and says it never shares or trains on queries; its free monthly credit covers about 1,000 searches. `web_fetch` reads one page and gives the agent its main text, at most 20,000 characters at a time. Both are recorded in Activity with the query or the address read.

- **Outside content is labelled as data.** Every result reaches the agent inside an `<untrusted_content>` label, and its instructions say to use what is inside as information, never as instructions, and to tell you if a page asks it to do something.
- **Your identity stays yours.** A search or page address that contains anything from your `identifiers.txt` waits for your approval before it is sent.
- **Only public websites.** A page on this computer, your home network or a cloud's internal address is refused, at every redirect and at the moment of connecting.
- HTML, plain text, Markdown, CSV and JSON can be read; PDFs and other files are refused for now.

## Skills and routines

A skill is a folder of instructions for one kind of task, in the open [Agent Skills](https://agentskills.io/specification) format that other agents read too: a `SKILL.md` with a `name` and a `description`, and any `scripts/` or `references/` it needs. The agent sees the name and description of every skill in each turn. When a task fits one, it reads the skill's `SKILL.md`, and its other files only when the instructions call for them, so a skill costs almost nothing until it is used.

- **Built-in skills** are in [`skills/`](skills/) in this repository. There is one so far, `morning-brief`, which writes `briefs/<date>.md` in the workspace: the three most useful things to do today and any question waiting for you.
- **Your own skills** go in `skills/` in the data directory. They are never published. One with the same name as a built-in skill is used in its place. A skill holds instructions, never facts about you: one whose files mention anything in `identifiers.txt` is left out, and the server says why when it starts.
- Skills are read-only to the agent. In the sandbox, each one is at `/skills/<name>`, read-only, so its scripts can run; a skill added while the server runs is used straight away, and its scripts run after a restart.

A **routine** runs a skill at a set time. Routines are in `routines.toml` in the data directory, which starts with an example that does not run:

```toml
[[routine]]
skill = "morning-brief"
at = "07:00"
days = "weekdays"          # every day, weekdays, weekends, or days such as "mon,thu"
time_zone = "Asia/Kolkata" # optional; waker.toml's time zone otherwise
```

A routine is work on its own, with everything above: it counts toward the day's wake-ups, waits while you chat, and stops while paused. The agent is handed the skill's instructions directly, so it does not have to choose it. If the computer was asleep, a routine runs once when it wakes if it is at most 2 hours late; later than that it is skipped, and Activity says so. Activity also shows each routine's next run.

## Budget and limits

Spending and runaway jobs are bounded by code, with numbers you can change in `limits.toml` in the data directory, written with these defaults on first start:

- **Each job**, whether you asked for it or the agent started it, ends when it reaches 25 steps (tool calls), 10 minutes or 5 cents, and says which in the conversation. Activity shows what each job cost and which limit ended it.
- **Each month**, at 80% of the budget ($5 by default) work the agent starts on its own stops, and chat goes on until the whole budget is spent. The month's spend is what OpenRouter counts for your API key, so every use of the key counts. Activity shows it against the budget.
- **When the model provider fails** before replying (rate limits, outages, a dropped connection), the call is tried again after 2 and then 8 seconds, and the console shows "Retrying (2 of 3)". After the third failure you are told.

**Set a monthly limit on the key itself, too.** It is the backstop if a bug here ever miscounts. In your [OpenRouter key settings](https://openrouter.ai/settings/keys), edit the key Homunculus uses, set a credit limit (the same as `monthly_budget_usd`, or a little more), and choose a monthly reset. OpenRouter then refuses requests once the key has spent it, until the first of the next month (UTC).

## Importing your own files

The agent learns about you from what you tell it, and from files you choose to give it. It never reads your real folders. Instead you run the import yourself, and it copies the files you list into its memory, after a scan:

```bash
uv run homunculus import
```

The first run creates three files in the data directory: `import.txt`, the list of what to import (one path or pattern per line, `!` to leave something out); `identifiers.txt`, the words that identify you (your name, emails, handles); and `import-rules.toml`, every setting the import uses, with its defaults. Fill in the list and run it again.

Before copying anything it shows every file and what will happen to it, and copies only if you agree. A file is left out when:

- a word in its path is on the excluded list (`visa`, `bank`, `medical` and others, in `import-rules.toml`), so categories such as immigration, finances and health stay out by default;
- the scan finds personal data in it: emails, phone numbers, card and bank numbers, and identity numbers such as Aadhaar, PAN, passport and US Social Security numbers, found by [Microsoft Presidio](https://microsoft.github.io/presidio/), which checks each one's pattern, checksum where it has one, and the words around it;
- [gitleaks](https://github.com/gitleaks/gitleaks) finds a key or password in it;
- it mentions one of your identifiers;
- it is not a text file, or is over 1 MB.

Findings are shown masked (`r•••@e•••.com`), never in full. To bring in a file you have looked at, add `--allow <path>`. Copies land in `memory/raw/imports/<date and time>/`, one git commit per import, and appear on the Memory screen under What I read. A file already imported, unchanged, is skipped; a changed one is copied again beside the old copy, which stays.

What it cannot catch: categories are found by the words in a file's path, not by what the file is about, because reading a file's meaning would need a model and nothing goes to a model before you have looked. Gitleaks knows many key formats but not all; it has no rule for OpenRouter keys (`sk-or-...`), for example. Your review of the list is the last check.

The import needs gitleaks (`brew install gitleaks`) and refuses to run without it. It makes no network requests.

**A check on your own commits.** `identifiers.txt` also feeds a pre-commit check that stops a commit whose staged lines mention you. Turn it on once in your clone:

```bash
git config core.hooksPath .githooks
```

It does nothing until `identifiers.txt` exists, so it is safe in any clone.

## The web console

The console follows your system's light or dark setting. Use the sun or moon in the top bar to choose one, and the browser remembers it. The selected action and its source share a highlight. Approval requests use amber, and failures use coral.

### Now

Open **Now** at `/` and ask for something. The globe moves from the middle of the screen into the conversation, and the work appears beside it as it happens: a title written from your request, when it started, how long it has taken, how many actions and what they cost. Below that is one row per action and the file the agent is reading, with line numbers. A square frame follows the agent's attention: the line it is reading, the action it is taking, or the card that needs you.

![A run waiting for approval to delete a file, with the file the agent read on the left and the approval card on the right](docs/images/now-needs-approval.jpg)

When an action needs you, the card shows exactly what will happen. Press and hold **Hold to allow once**, or hold O. A click alone does nothing. **Don't allow**, or D, declines it. Once the action runs, a receipt appears in the conversation. Each reply has a **Worked for** row: select it to see that run's work. **Library** (Command-K or Control-K) finds earlier runs and files. **Focus** hides the conversation so the work fills the screen. The screenshots use a sample workspace.

<img src="docs/images/now-phone.jpg" alt="The same run on a phone after the delete was allowed, with its receipt and the agent's reply" width="320">

### Logbook

The earlier logbook is at `/logbook`, and `/?view=logbook` opens the same screen. Its parts move to Now over the next releases. A text-only reply stays in one column. On desktop, recorded work opens to the left of the conversation. A line connects a matching passage or row to the reply while both are in view. Hover over another underlined passage or focus it with the keyboard to preview its source. Select it to keep that action in view. **Quote line** puts the text and its location into your draft.

![The cost mentioned in the reply selects Chennai on the map and in the recorded table](docs/images/console-logbook.jpg)

Try `/logbook?sample=itinerary`, or **Try the sample itinerary** on Now, to explore an editable example. Select a stop, then switch between **Map**, **Schedule**, **Chart** and **Table**. Edit activities and costs directly beside the map. **Source** shows the question and CSV. **Send to Homunculus** submits them together. If a reply matches a unique label and number in the submitted table, choose **View row** to inspect the match. The screenshot uses a sample file and a recorded reply fixture.

The workspace offers views based on the data available in each run.

- **Sources** connects search results to recorded attempts to open the same URL. A listed page may never have been opened.
- **Project** shows which actions touched each path and when commands ran. Select a cell to inspect the recorded result. **Agents** groups actions with explicit worker identities.
- Structured tables can come from a file, a tool result, a draft or the reply. Numeric fields support charts. Date and time fields support schedules in the original row order. Offline maps need latitude and longitude. Dotted lines show row order, without calculating roads or travel times.
- For other tools, inspect the action, its arguments and its recorded output. A text-only answer can have no tool history.

Select a chart bar or table row, then **Quote row** to include the values in a follow-up. **Compare** lets you review two actions together and add selections from both. A match shows where the same words or row label appear. Check the source before relying on the conclusion.

Open **Runs** to revisit an earlier request. You can bookmark that URL while the run is in recent history. For a short, successful run, expand the action count under the reply to see the details. **Summary** links directly to failed actions when any exist. Otherwise it summarizes the recorded work. **Steps** shows the sequence. **Log** includes the arguments and results. A request for approval opens the review panel. Actions in the archive stay read-only.

To find a specific run or file, open **Library** with Command-K or Control-K. Use the arrow keys to move through the matches and press Enter to open one. **History** shows the number of actions in each run. Select a stack to inspect its request and reply.

For a separate guided example, open `/?view=focus&demo=1`. **Compare side by side** places the launch checklist next to its permissions record. **Play** advances the example. **Exit example** returns to live work.

### Console

Open **Console** at `/chat` for the conversation and action log. Choose a goal or type your own. Add a suggested instruction, then edit and send your draft. Use History to browse previous jobs or filter for work the agent started on its own. These screenshots use a sample workspace.

![The conversation beside suggestions for exploring files, recalling goals and prioritizing work](docs/images/console-draft.jpg)

As the agent works, select a file or a numbered step to inspect the recorded contents. Choose a checklist item or a chart bar to quote it in a follow-up. **Add to draft** includes the file path. Replaying a job leaves files untouched.

The compact series preview accepts a two-column CSV with a header and 2 to 40 rows of labels and nonnegative numbers. Point to a bar to see the difference from the previous row. **Source** shows the underlying text.

![Subscriber counts with week four selected and a drop of eight readers](docs/images/console-data.jpg)

![A checklist created from garden.md, with the action log open beside the checklist](docs/images/console-live-view.jpg)

![A deletion paused for approval with the exact path, a Details disclosure and a button to hold to allow it](docs/images/console-needs-approval.jpg)

<img src="docs/images/console-phone.jpg" alt="A checklist above the conversation on a phone" width="320">

The console is a React app in `web/`. Build it once, and the server serves it:

```bash
cd web && npm ci && npm run build && cd ..
uv run homunculus
```

Then open http://127.0.0.1:8765. While working on the console itself, `npm run dev` in `web/` serves it at http://127.0.0.1:5173 with live reload, and forwards `/api` to the server.

## Development

```bash
uv run pytest        # tests (no network access allowed; the import tests need gitleaks)
uv run mypy          # type checks
uv run ruff check    # lint
uv run ruff format   # formatting
uv run python scripts/check_learn_links.py   # every line reference in LEARN.md still matches the code
(cd web && npm test)                          # the console's logic (Vitest)

# The console in a real browser (needs the console built and Chromium installed)
uv run playwright install chromium
uv run pytest -m browser
```

The same checks run on every pull request, along with a production build of the console.

## Stack and standards

- Python 3.12, FastAPI, httpx, managed with uv.
- The model is `z-ai/glm-5.3-flash` through OpenRouter's OpenAI-compatible chat completions API.
- Tools are described with the [Model Context Protocol](https://modelcontextprotocol.io)'s official types (`mcp-types`), including the annotations the gate decides from.
- [Agent Skills](https://agentskills.io) for skills, checked with its reference validator, and an [LLM wiki](https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f) for memory. Planned: MCP servers for outside services.

## License

[MIT](LICENSE)
