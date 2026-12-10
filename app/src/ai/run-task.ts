// One AI task: check the key and the budget, call Claude once, record what it used.
import { reserveBudget, type TaskType } from 'src/ai/budget';
import { AiCallError, type AiClient, type AiRequest } from 'src/ai/client';
import { AI_MODEL, worstCaseCostUsd } from 'src/ai/cost';
import { redactKeys } from 'src/ai/redact';
import { type AiSettings, KEY_HELP } from 'src/ai/settings';
import { type CrmClient } from 'src/discovery/crm';

export type AiContext = {
  client: CrmClient;
  settings: AiSettings;
  // Absent until a key is set.
  ai?: AiClient;
  now: () => Date;
  // Told what each call is counted at, including a failed one that may have been charged.
  onCost?: (usd: number) => void;
};

// The task could cost more than the run it belongs to has left. Raised before anything is reserved or sent.
export class RunCapError extends Error {}

export const requireAi = ({ ai, settings }: AiContext): AiClient => {
  if (!ai || !settings.apiKey) throw new Error(KEY_HELP);
  if (settings.problem) throw new Error(settings.problem);

  return ai;
};

export const runTask = async <TResult>(
  context: AiContext,
  task: {
    type: TaskType;
    name: string;
    promptVersion: string;
    request: AiRequest;
    // Dollars the caller (an agent run) has left. The task's worst case must fit, so the run's cap cannot be passed.
    capUsd?: number;
    // A fixed id for the usage record: the task can then be reserved only once (budget.ts).
    reservationId?: string;
  },
  read: (data: unknown) => TResult,
): Promise<{ result: TResult; model: string; costUsd: number }> => {
  const ai = requireAi(context);
  const { system, user, schema, maxTokens, model = AI_MODEL } = task.request;
  const bytes = new TextEncoder().encode(system + user + JSON.stringify(schema)).length;
  const worstCaseUsd = worstCaseCostUsd(bytes, maxTokens, model);

  if (task.capUsd !== undefined && worstCaseUsd > task.capUsd) {
    throw new RunCapError(
      `This check could cost up to $${worstCaseUsd.toFixed(2)}, and this run has only $${Math.max(task.capUsd, 0).toFixed(2)} left under its dollar cap, so it was not started.`,
    );
  }

  const reservation = await reserveBudget(
    context.client,
    context.settings,
    {
      type: task.type,
      name: task.name,
      model,
      promptVersion: task.promptVersion,
      worstCaseUsd,
      ...(task.reservationId ? { id: task.reservationId } : {}),
    },
    context.now(),
  );

  let response;

  try {
    response = await ai.complete(task.request);
  } catch (error) {
    const known = error instanceof AiCallError;
    const message = redactKeys(
      known ? error.message : 'Claude could not finish the request. It may still have been charged.',
      context.settings.apiKey,
    );

    if (known && error.billed === 'no') {
      await reservation.notCharged(message);
    } else {
      await reservation.unknown(message);
      context.onCost?.(worstCaseUsd);
    }

    throw new Error(message);
  }

  const costUsd = await reservation.done(response.model, response.attempts);

  context.onCost?.(costUsd);

  if (response.stopReason === 'refusal') throw new Error('Claude declined this request. Nothing was saved.');
  if (response.stopReason === 'max_tokens') throw new Error('Claude’s answer was cut off. Nothing was saved.');

  let data: unknown;

  try {
    data = JSON.parse(response.text);
  } catch {
    throw new Error('Claude’s answer could not be read. Nothing was saved.');
  }

  return { result: read(data), model: response.model, costUsd };
};
