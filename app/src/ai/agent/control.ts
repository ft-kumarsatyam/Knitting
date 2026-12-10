// The "Stop all agents" switch. One record, read before every model turn and every tool call.
// If it cannot be read, or holds something that is not a plain yes or no, agents stop: a switch
// that fails open is no switch.
import { recordId } from 'src/ai/draft';
import { readAll } from 'src/ai/crm';
import { createRecord, type CrmClient, updateRecord } from 'src/discovery/crm';
import { cleanLine } from 'src/discovery/text';

export const CONTROL_ID = recordId('agent-control');

export type StopAllState = {
  stopped: boolean;
  // True when the setting could not be read; agents are stopped meanwhile.
  unreadable?: boolean;
  changedAt?: string;
  note?: string;
};

// A filter that names deletedAt, so deleted records come back too.
const WITH_DELETED = { or: [{ deletedAt: { is: 'NULL' } }, { deletedAt: { is: 'NOT_NULL' } }] };
const FIELDS = { stopAll: true, changedAt: true, note: true, deletedAt: true };

export const readStopAll = async (client: CrmClient): Promise<StopAllState> => {
  try {
    const every = await readAll(client, 'agentControls', FIELDS, WITH_DELETED);
    const records = every.filter((record) => !record.deletedAt);

    // A switch somebody deleted must not turn agents on. While only deleted records are left,
    // agents stay stopped; turning them back on (setStopAll) makes a live record.
    if (records.length === 0 && every.length > 0) {
      return { stopped: true, note: 'The stop switch record was deleted, so agents stay stopped until you turn them back on.' };
    }

    // Never set means not stopped. Any record that is on, or is not a clear yes or no, stops everything.
    const stopped = records.some((record) => record.stopAll !== false);
    const latest = [...records].sort((a, b) => String(b.changedAt ?? '').localeCompare(String(a.changedAt ?? '')))[0];

    if (records.some((record) => typeof record.stopAll !== 'boolean')) {
      return { stopped: true, unreadable: true, note: 'The stop switch holds something that is not on or off.' };
    }

    return {
      stopped,
      ...(latest?.changedAt ? { changedAt: latest.changedAt } : {}),
      ...(latest?.note ? { note: cleanLine(latest.note, 200) } : {}),
    };
  } catch {
    return { stopped: true, unreadable: true, note: 'The stop switch could not be read.' };
  }
};

export const setStopAll = async (client: CrmClient, stopped: boolean, now: Date, note?: string): Promise<StopAllState> => {
  if (typeof stopped !== 'boolean') throw new Error('Say whether to stop all agents: true or false.');

  const data = {
    name: 'Stop all agents',
    stopAll: stopped,
    changedAt: now.toISOString(),
    note: cleanLine(note ?? (stopped ? 'Stopped by the owner.' : 'Allowed again by the owner.'), 200),
  };
  const every = await readAll(client, 'agentControls', FIELDS, WITH_DELETED);
  const existing = every.filter((record) => !record.deletedAt);

  if (existing.length > 0) {
    // Every copy is set, so a second record made by a race cannot hold the old answer.
    for (const record of existing) await updateRecord(client, 'agentControl', record.id, data);
  } else {
    // The first record has the fixed id. When it was deleted its id is still taken, so the new one
    // gets the next: two requests at the same moment make the same id, and one of them sets it.
    const id = every.length === 0 ? CONTROL_ID : recordId(`agent-control:${every.length}`);

    try {
      await createRecord(client, 'agentControl', { id, ...data });
    } catch {
      // Created by a request at the same moment: set it.
      await updateRecord(client, 'agentControl', id, data);
    }
  }

  return readStopAll(client);
};
