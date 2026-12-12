// Start in worktree: an Open button when the task has a worktree in Orca, else Start, which opens a
// form (project, base branch, agent, worktree name, prompt) filled from the plugin settings.
import { Button, Callout, Card, Input, Row, Select, Stack, Text, Textarea, read } from 'orca'
import { AGENTS, baseBranchProblem, projectKey, worktreeNameProblem } from '../../../shared/worktree'
import type { TaskDetail } from '../../../shared/model'
import * as s from '../../state'
import * as w from '../../worktree'

const AGENT_OPTIONS = AGENTS.map((a) => ({ value: a.id, label: a.label }))

function Problem({ text }: { text: string | null }) {
  return text ? (
    <Text size="xs" tone="danger">
      {text}
    </Text>
  ) : null
}

function StartForm({ form }: { form: s.WorktreeForm }) {
  const projects = form.draft.projects.map((p) => ({
    value: projectKey(p),
    label: p.hostId && p.hostId !== 'local' ? `${p.name} (${p.hostId})` : p.name
  }))
  const off = form.starting
  const mapped = form.draft.unknownMappedProject
  return (
    <Card title="Start in worktree">
      <Stack gap="sm">
        {projects.length === 0 ? <Callout tone="warning">Orca has no Git project yet. Add one in Orca first.</Callout> : null}
        {mapped ? (
          <Callout tone="warning">{`The setting "Orca project per ClickUp List" names "${mapped}", but Orca has no such project.`}</Callout>
        ) : null}
        <Select
          label="Orca project"
          placeholder="Pick a project"
          value={form.projectKey}
          options={projects}
          disabled={off}
          onChange={(v) => w.patchForm('projectKey', v)}
        />
        <Input
          label="Base branch"
          placeholder="Project default"
          value={form.baseBranch}
          maxLength={255}
          invalid={baseBranchProblem(form.baseBranch.trim()) !== null}
          disabled={off}
          onChange={(v) => w.patchForm('baseBranch', v)}
        />
        <Problem text={baseBranchProblem(form.baseBranch.trim())} />
        <Select label="Agent" value={form.agent} options={AGENT_OPTIONS} disabled={off} onChange={(v) => w.patchForm('agent', v)} />
        <Input
          label="Worktree name"
          value={form.name}
          maxLength={200}
          invalid={worktreeNameProblem(form.name.trim()) !== null}
          disabled={off}
          onChange={(v) => w.patchForm('name', v)}
        />
        <Problem text={worktreeNameProblem(form.name.trim())} />
        <Text size="xs" muted>
          Orca adds its branch prefix (Settings → Git) to make the branch name.
        </Text>
        {form.agent !== 'none' ? (
          <Textarea
            label="Prompt"
            value={form.prompt}
            rows={10}
            maxLength={16000}
            disabled={off}
            onChange={(v) => w.patchForm('prompt', v)}
          />
        ) : null}
        {form.error ? <Callout tone="danger">{w.worktreeMessage(form.error)}</Callout> : null}
        <Row gap="xs">
          <Button size="sm" icon="play" disabled={off || w.formProblem(form) !== null} onPress={() => void w.start()}>
            {off ? 'Starting…' : 'Start'}
          </Button>
          <Button size="sm" variant="ghost" disabled={off} onPress={w.cancelForm}>
            Cancel
          </Button>
        </Row>
      </Stack>
    </Card>
  )
}

export function Worktree({ task }: { task: TaskDetail }) {
  const form = read(s.worktreeForm)
  if (form && form.taskId === task.id) return <StartForm form={form} />
  const all = read(s.worktree)
  const view = all && all.taskId === task.id ? all : null
  const link = view?.state?.link ?? null
  const exists = view?.state?.exists === true && link !== null
  const busy = view?.busy ?? null
  return (
    <Stack gap="xs">
      {view?.notice ? <Callout tone={view.notice.tone}>{view.notice.text}</Callout> : null}
      {view?.error ? <Callout tone="danger">{w.worktreeMessage(view.error)}</Callout> : null}
      <Row gap="sm" align="center" wrap>
        {exists ? (
          <Button size="sm" icon="branch" disabled={busy !== null} onPress={() => void w.openLinked(task.id)}>
            {busy === 'open' ? 'Opening…' : 'Open worktree'}
          </Button>
        ) : (
          <Button
            size="sm"
            icon="play"
            disabled={view?.loading === true || busy !== null}
            onPress={() => void w.openForm(task.id)}
          >
            {busy === 'prepare' ? 'Preparing…' : 'Start in worktree'}
          </Button>
        )}
        {link ? (
          <Text size="xs" muted>
            {exists ? link.name : `${link.name} is no longer in Orca`}
          </Text>
        ) : null}
      </Row>
    </Stack>
  )
}
