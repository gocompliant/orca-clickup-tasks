# ClickUp Tasks for Orca

A ClickUp integration for [Orca](https://orca.dev): your ClickUp tasks in Orca's sidebar. See what is assigned to you, browse Spaces, Folders and Lists, edit tasks, checklists, subtasks and comments, and start a task in a new worktree with a coding agent, without leaving Orca.

![ClickUp Tasks panel in Orca's sidebar](assets/cover.png)

## Features

- A sidebar panel listing the ClickUp tasks assigned to you, grouped by status, with priority and due date.
- Filters and presets (search, List, priority, due, created today, no time estimate) and sorting by due date, priority or last update.
- **Browse** any Space › Folder › List of your Workspace, with "Show closed" and paging.
- A full task view: properties, description, checklists, subtasks, attachments and comments.
- Edit the task in place: title, status, priority, assignees, watchers, start/due date, time estimate, tags, parent, and the description (Markdown with preview). Each change saves to ClickUp right away.
- Checklists, subtasks and comments: add, check off, rename, delete, reply, @mention, assign and resolve.
- **Start in worktree**: one press creates an Orca worktree for the task and starts a coding agent in it, with the task as its prompt. A second press opens the same worktree.
- Cached list, refreshed on demand (nothing polls ClickUp in the background).

## Start in worktree

1. Open a task and press **Start in worktree**.
2. Check the form: Orca project, base branch, agent, worktree name and prompt. All are filled from the [settings](#settings) and can be changed.
3. Press **Start**. Orca creates the worktree, opens it and starts the agent with the prompt.

The task then shows **Open worktree** instead. If you remove the worktree in Orca, the task offers **Start in worktree** again.

- **Branch name**: Orca adds its own branch prefix (Settings → Git → Branch prefix: your Git username, a custom prefix or none) to the worktree name. The plugin cannot set the branch name on its own.
- **Project**: the form picks the project set for the task's List or Space (setting *Orca project per ClickUp List*), else the project you last used for that List, else the only project. It also remembers the last base branch per List.
- **Status**: with *ClickUp status on start* set, the task moves to that status once the worktree exists.

## Install

```sh
orca plugin install gthjnk/orca-clickup-tasks --json
# or pin a version tag
orca plugin install gthjnk/orca-clickup-tasks@v0.2.0 --json
```

The plugin runs code, so the first install exits with `approval_required` and prints an `--approve` fingerprint. Review the [permissions](#permissions) below, then re-run the same command with `--approve <fingerprint>`.

Update with `orca plugin update --all` and remove with `orca plugin uninstall <plugin-key>`.

Requires Orca `>=1.4.274`.

## Connect

1. Open the **ClickUp Tasks** panel in Orca and press **Open ClickUp settings ↗** (or go to ClickUp → avatar → **Settings** → **Apps**).
2. Under **API Token**, press **Generate** (first time only) or **Copy**. The token starts with `pk_`.
3. Paste it into the panel and press **Connect**.
4. If you belong to more than one ClickUp Workspace, pick one.

## Permissions

Orca shows these when you approve the plugin. Nothing beyond this list is requested.

| Capability | Why |
|---|---|
| `secrets:own` | Store your ClickUp token in the OS keychain. |
| `storage:own` | Cache your task list and the Workspace hierarchy, remember your Workspace choice, and keep which worktree belongs to which task. |
| `settings:own` | Read the [settings](#settings) for *Start in worktree*. |
| `workspace:read` | List your Orca projects for the form, and check that a task's worktree still exists. |
| `workspace:create` | Create the worktree when you press **Start**. |
| `workspace:write` | Open a task's existing worktree when you press **Open worktree**. |
| `agent:launch` | Start the agent you picked in the new worktree, with the prompt. |

The plugin acts on your workspaces only when you press **Start** or **Open worktree**. It does not read or type into terminals and has no hooks. Only its background worker talks to the network, and only to `api.clickup.com`.

## Settings

Find them in Orca under **Settings → Plugins → ClickUp Tasks**. All are optional.

| Setting | Default | What it does |
|---|---|---|
| Worktree name (`worktreeNameTemplate`) | `{customId\|id}-{title}` | Name of the new worktree. Orca adds its branch prefix to make the branch name. |
| Agent prompt (`promptTemplate`) | Task name, link, List, status, description and checklists, as Markdown | First prompt sent to the agent. A heading whose section ends up empty is dropped. |
| Title slug: maximum length (`slugMaxLength`) | `60` | Longest `{title}`, cut at a word end. |
| Title slug: word separator (`slugSeparator`) | `-` | `-`, `_` or `.` between the words of `{title}`. |
| Title slug: umlauts (`slugUmlauts`) | `strip` | `strip`: ä → a, é → e. `expand`: ä → ae. ß is always ss. |
| Default agent (`defaultAgent`) | `claude` | Agent the form picks first, or `none` for a worktree without an agent. |
| Orca project per ClickUp List (`projectByList`) | empty | One line per entry: `List or Space id = project name or id`. A List entry wins over its Space. |
| ClickUp status on start (`statusOnStart`) | empty | Status the task moves to when its worktree is created. Empty keeps the status. |
| Your name for `{user}` (`userName`) | empty | Value of `{user}`. Empty uses your OS user name. |
| Start the agent through (`launchVia`) | `cli` | `cli`: Orca's CLI, which follows your Chat or terminal choice for the agent (local projects only). `api`: the plugin API, which always starts the agent in a terminal. |
| Orca CLI path (`orcaCliPath`) | empty | Only for `cli`. Empty finds the `orca` command next to the running Orca. |

**Template tokens**

| Token | Value |
|---|---|
| `{id}` | ClickUp task ID, e.g. `86c1x2a` |
| `{customId}` | Custom task ID, e.g. `ENG-142`; empty when the Workspace has none |
| `{customId\|id}` | Custom task ID, else the task ID. Any `{a\|b}` chain takes the first non-empty value |
| `{title}` | Task name as a slug (see the slug settings) |
| `{rawTitle}` | Task name as written |
| `{url}` | Link to the task in ClickUp |
| `{list}` | Name of the task's List |
| `{status}` | Current status |
| `{user}` | The *Your name* setting, else your OS user name |
| `{description}` | Task description (Markdown) |
| `{checklists}` | Checklists as Markdown task lists |

In the worktree name, characters Git does not allow become the separator, and accents are removed.

**Example**: worktrees named `alex_ENG-142_Fix-login-redirect` on branches `feature/alex_ENG-142_Fix-login-redirect`:

- Orca: Settings → Git → Branch prefix → custom `feature/`.
- Plugin settings:

  | Setting | Value |
  |---|---|
  | Worktree name | `{user}_{customId}_{title}` |
  | Your name for `{user}` | `alex` |
  | Title slug: maximum length | `100` |
  | Orca project per ClickUp List | `901512345678 = web-app` |
  | ClickUp status on start | `in progress` |

## Privacy & security

- Your token is kept in the OS keychain via Orca's secrets store. It is never logged, never written to storage, and never kept in the panel after you submit it.
- ClickUp changes only when you change something: each edit in the task view saves that one field. Text edits check that the task has not changed in ClickUp first, so you never overwrite someone else's edit.
- No telemetry. The plugin talks only to the ClickUp API.
- *Start in worktree* sends the task's text to the agent you pick, as its prompt. Check the prompt in the form before you press **Start**.

## Limitations

- Personal API token, not OAuth.
- Not on Orca's Tasks page, and not in the "Create From" list of Orca's New Workspace dialog: plugins cannot add sources there yet ([stablyai/orca#26281](https://github.com/stablyai/orca/issues/26281)). Use **Start in worktree** in the task view instead.
- The branch name is Orca's branch prefix plus the worktree name; the plugin API has no separate branch field.
- The plugin API starts the agent in a terminal, even when your default is a chat. Until Orca fixes that, the worker runs `orca worktree create` instead (*Start the agent through*: `cli`, the default). Projects on other hosts and starts without an agent use the plugin API.
- Not included yet: creating top-level tasks, time tracking, multiple accounts.
- ClickUp allows about 100 requests a minute; refresh is disabled briefly if you hit the limit.

## Development

```sh
orca plugin test .
npx -y -p typescript@5.9.3 tsc -p . --noEmit
orca plugin check . --json
orca plugin dev watch .
```

Design and structure: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## License

MIT
