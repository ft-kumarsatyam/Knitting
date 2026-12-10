import { defineObject, FieldType, NumberDataType } from 'twenty-sdk/define';

import { AGENT_OBJECT_IDS, AGENT_OPTION_IDS, AGENT_RUN_FIELD_IDS as ID } from 'src/constants/agent-identifiers';

// One run of an agent: Claude choosing its own steps with tools, from the in-app loop (APP) or
// from Claude Desktop / Claude Code over MCP (MCP). Its steps are agentStep records
// (docs/AGENT_CONTRACT.md sections 4 and 6). A run can read, research and propose. It has no
// tool that approves or sends, so nothing here can leave the CRM.
const text = (universalIdentifier: string, name: string, label: string, rows = 3) => ({
  universalIdentifier,
  name,
  type: FieldType.TEXT as const,
  label,
  isUIEditable: false,
  universalSettings: { displayedMaxRows: rows },
});

const when = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.DATE_TIME as const,
  label,
  isUIEditable: false,
});

const count = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER as const,
  label,
  isUIEditable: false,
});

const usd = (universalIdentifier: string, name: string, label: string) => ({
  universalIdentifier,
  name,
  type: FieldType.NUMBER as const,
  label,
  isUIEditable: false,
  universalSettings: { dataType: NumberDataType.FLOAT, decimals: 6 },
});

export default defineObject({
  universalIdentifier: AGENT_OBJECT_IDS.agentRun,
  nameSingular: 'agentRun',
  namePlural: 'agentRuns',
  labelSingular: 'Agent run',
  labelPlural: 'Agent runs',
  description:
    'One run of an AI agent: its goal, how it ended, what it cost and every step it took. Agents can read, research and propose; they cannot approve or send.',
  icon: 'IconRobot',
  labelIdentifierFieldMetadataUniversalIdentifier: ID.name,
  fields: [
    { universalIdentifier: ID.name, name: 'name', type: FieldType.TEXT, label: 'Run' },
    {
      universalIdentifier: ID.source,
      name: 'source',
      type: FieldType.SELECT,
      label: 'Started from',
      isUIEditable: false,
      options: [
        { id: AGENT_OPTION_IDS.sourceApp, value: 'APP', label: 'Knitting app', position: 0, color: 'gray' },
        { id: AGENT_OPTION_IDS.sourceMcp, value: 'MCP', label: 'Claude Desktop / Claude Code (MCP)', position: 1, color: 'blue' },
      ],
    },
    text(ID.goal, 'goal', 'Goal', 3),
    {
      universalIdentifier: ID.state,
      name: 'state',
      type: FieldType.SELECT,
      label: 'State',
      isUIEditable: false,
      options: [
        { id: AGENT_OPTION_IDS.stateQueued, value: 'QUEUED', label: 'Waiting for a free place', position: 0, color: 'gray' },
        { id: AGENT_OPTION_IDS.stateRunning, value: 'RUNNING', label: 'Running', position: 1, color: 'blue' },
        { id: AGENT_OPTION_IDS.stateDone, value: 'DONE', label: 'Done', position: 2, color: 'green' },
        { id: AGENT_OPTION_IDS.stateStopped, value: 'STOPPED', label: 'Stopped (a limit or Stop all agents)', position: 3, color: 'yellow' },
        { id: AGENT_OPTION_IDS.stateCancelled, value: 'CANCELLED', label: 'Cancelled', position: 4, color: 'gray' },
        { id: AGENT_OPTION_IDS.stateFailed, value: 'FAILED', label: 'Failed', position: 5, color: 'red' },
      ],
    },
    count(ID.stepCount, 'stepCount', 'Steps taken'),
    count(ID.maxSteps, 'maxSteps', 'Most steps allowed'),
    usd(ID.maxUsd, 'maxUsd', 'Most it may cost (USD)'),
    usd(ID.costUsd, 'costUsd', 'Estimated cost (USD)'),
    text(ID.note, 'note', 'How it ended', 4),
    { universalIdentifier: ID.model, name: 'model', type: FieldType.TEXT, label: 'Model', isUIEditable: false },
    { universalIdentifier: ID.promptVersion, name: 'promptVersion', type: FieldType.TEXT, label: 'Prompt version', isUIEditable: false },
    // The company this run is about, as text: at most one active run per company.
    { universalIdentifier: ID.companyKey, name: 'companyKey', type: FieldType.TEXT, label: 'Company id', isUIEditable: false },
    when(ID.heartbeatAt, 'heartbeatAt', 'Last sign of life'),
    when(ID.leaseUntil, 'leaseUntil', 'Lease runs out'),
    { universalIdentifier: ID.chainHead, name: 'chainHead', type: FieldType.TEXT, label: 'Hash of the last step', isUIEditable: false },
    when(ID.startedAt, 'startedAt', 'Started'),
    when(ID.finishedAt, 'finishedAt', 'Finished'),
    when(ID.cancelRequestedAt, 'cancelRequestedAt', 'Cancel requested'),
  ],
});
