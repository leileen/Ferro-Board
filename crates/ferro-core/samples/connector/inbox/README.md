# Inbox File

A tiny FerroBoard connector, kept as the example for [CONNECTORS.md](../../../CONNECTORS.md). Each
line you write into a text file becomes a work item.

## What it does

- Its settings are all in Settings › Connectors, in its row: the file (type a path or choose one),
  the project its items go to, and a lane (To Do unless you name another). It isn't listed in
  Project Settings.
- Every minute, each non-empty line in the file becomes a work item in that lane, with the line as
  its title. A file's items are added in one batch, so either all of them are added or none are.
  Then the file is emptied.
- The connector's row shows "Added 3 items" or "Nothing new".
- Validate checks that the file exists.
- It asks only for `read` and `write-tasks`. Its edits show in History as `inbox`.

## Try it

```bash
touch ~/inbox.txt
ferroboard connector add samples/connector/inbox --yes
ferroboard connector set inbox file ~/inbox.txt
ferroboard connector set inbox project WEB
ferroboard connector set inbox lane "In Progress"   # optional
ferroboard connector enable inbox
echo "Call the printer people" >> ~/inbox.txt
ferroboard connector run inbox
```

The app (or `ferroboard connector serve`) then runs it every minute. `ferroboard connector log inbox`
shows what each run did.

## How it's built

- [`connector.json`](connector.json): its id, schedule (`every: 1m`), permissions, and its
  settings (`file`, `project`, `lane`).
- [`bin/inbox`](bin/inbox): Python 3, no packages. It reads its settings as JSON on stdin, and
  sends `create_task` calls to `$FERROBOARD batch`. It prints `{"status": …}` or
  `{"error": …, "setting": "file"}` lines for the app, and writes the rest to stderr, which goes
  to its log.

On macOS and Linux it starts the Python script. On Windows, `bin/inbox.cmd` starts the same script
with `py -3` or `python`.
